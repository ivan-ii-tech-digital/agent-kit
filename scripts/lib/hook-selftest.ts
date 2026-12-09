// The hook runner's self-test (run-hook-fixtures.ts --self-test; tests/tooling/hook-runner.test.ts runs each check as a
// test): the runner, run on the toy trees of tests/selftest/, must pass the toy suite and report every planted fault.
import { spawn } from "node:child_process";
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { git, jobs, pool, tempDir } from "./harness.ts";

export type SelfCheck = { name: string; run: () => Promise<{ ok: boolean; out: string }> };
type Out = { code: number; out: string };

const RUNNER = join(import.meta.dirname, "../run-hook-fixtures.ts");

/** The runner's stdout (stderr after it, for a failure's report) and exit code; a run is whole (no AK_HOOK_SHARD). */
function runner(args: string[], env: Record<string, string> = {}): Promise<Out> {
  const e: NodeJS.ProcessEnv = { ...process.env, AK_PARALLEL_JOBS: "1", ...env }; // the checks run in parallel, each run serial
  delete e.AK_HOOK_SHARD;
  return new Promise((done) => {
    const c = spawn(process.execPath, [RUNNER, ...args], { env: e, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("error", (x) => done({ code: 127, out: String(x) }));
    c.on("close", (code) => done({ code: code ?? 128, out: err ? `${out}${err}` : out }));
  });
}
const has = (o: Out, re: RegExp) => re.test(o.out);
const both = (...o: Out[]) => o.map((x) => `(rc=${x.code})\n${x.out}`).join("\n");

/** A git repo holding the toy tree, a `good` branch whose fix commit adds a fixture that fails on main, a `bad` one whose does not. */
function robRepo(st: string): string {
  const r = tempDir("ak-selftest-rob");
  for (const d of ["plugins", "tests"]) cpSync(join(st, d), join(r, d), { recursive: true });
  const h = join(r, "plugins/selftest/src/hooks/toy-deny.ts");
  const fx = join(r, "tests/hooks/selftest/toy-deny");
  const commit = (m: string) => { git(r, "add", "-A"); git(r, "commit", "-q", "-m", m); };
  git(r, "init", "-q", "-b", "main");
  commit("init");
  git(r, "checkout", "-q", "-b", "good");
  const src = readFileSync(h, "utf8");
  const sudo = '  if (cmd.includes("sudo"))';
  if (!src.includes(sudo)) throw new Error(`${h}: no line starting ${sudo}`);
  writeFileSync(h, src.replace(sudo, `  if (cmd.includes("shred")) return deny("toy: shred is blocked");\n${sudo}`));
  const plain = JSON.parse(readFileSync(join(fx, "plain-pass.json"), "utf8"));
  writeFileSync(join(fx, "deny-shred.json"), JSON.stringify({ ...plain, payload: { ...plain.payload, tool_input: { command: "shred x" } }, expect: "deny" }, null, 2));
  commit("fix(selftest): deny shred");
  git(r, "checkout", "-q", "-b", "bad", "main");
  writeFileSync(h, `${src}// reworded\n`);
  writeFileSync(join(fx, "plain-pass-2.json"), readFileSync(join(fx, "plain-pass.json")));
  commit("fix(selftest): reword");
  return r;
}

/** Every self-test check, in report order. */
export function selfChecks(kit = resolve(import.meta.dirname, "../..")): SelfCheck[] {
  const st = join(kit, "tests/selftest");
  const mustFail = readdirSync(join(st, "must-fail")).filter((f) => f.endsWith(".json")).sort().map((f) => join(st, "must-fail", f));
  return [
    {
      // outer HOOK_* switches must never leak into a case: the toy deny cases still expect deny
      name: "toy suite passes (outer HOOK_* switches exported and ignored)",
      run: async () => { const o = await runner(["--root", st], { HOOK_TOY: "off", HOOK_TOY_STOP: "off", HOOK_TOY_CONFIG: "off" }); return { ok: o.code === 0, out: both(o) }; },
    },
    ...mustFail.map((f): SelfCheck => {
      const want: string = JSON.parse(readFileSync(f, "utf8")).description ?? "";
      return {
        name: `must-fail ${basename(f)}: a FAIL line reports '${want}'`,
        run: async () => {
          const o = await runner(["--root", st, f]);
          return { ok: o.code !== 0 && !!want && o.out.split("\n").some((l) => l.startsWith("FAIL ") && l.includes(want)), out: both(o) };
        },
      };
    }),
    {
      name: "AK_PARALLEL_JOBS=1 and AK_PARALLEL_JOBS=3 print the same lines",
      run: async () => { const [a, b] = await Promise.all([runner(["--root", st]), runner(["--root", st], { AK_PARALLEL_JOBS: "3" })]); return { ok: a.out === b.out, out: both(a, b) }; },
    },
    {
      name: "fixture-folder vs hook name mismatch is reported",
      run: async () => { const o = await runner(["--root", join(st, "mismatch")]); return { ok: o.code !== 0 && has(o, /^FAIL .*case names/m), out: both(o) }; },
    },
    {
      name: "coverage gaps are reported (missing HOOK_* and hooks.<key> off cases, missing absent-config case)",
      run: async () => {
        const o = await runner(["--root", join(st, "uncovered")]);
        const gaps = [/^FAIL coverage .*HOOK_UNCOVERED/m, /^FAIL coverage .*hooks\.example: "off"/m, /^FAIL coverage .*absent-config/m];
        return { ok: o.code !== 0 && gaps.every((re) => has(o, re)), out: both(o) };
      },
    },
    {
      name: "a hook (also one hooks.json runs from bin/) that fails closed on empty stdin or on a > 64 KB payload is reported",
      run: async () => {
        const o = await runner(["--root", join(st, "gaps")]);
        const ok = o.code !== 0 && [/^FAIL entry .*: empty stdin/m, /^FAIL entry .*: > 64 KB payload/m, /^FAIL entry plugins\/g\/bin\/ak-gbin: empty stdin/m].every((re) => has(o, re));
        return { ok, out: both(o) };
      },
    },
    {
      name: "a run that collects zero cases fails",
      run: async () => {
        const e = tempDir("ak-selftest-empty");
        const [a, b] = await Promise.all([runner(["--root", e]), runner([e])]);
        return { ok: a.code !== 0 && b.code !== 0 && has(a, /^FAIL .*no cases found/m) && has(b, /^FAIL .*no cases found/m), out: both(a, b) };
      },
    },
    {
      name: "mutate: every toy deny/ask/block is killed; an unguarded deny is named",
      run: async () => {
        const [a, b] = await Promise.all([runner(["--root", st, "--mutate"]), runner(["--root", join(st, "gaps"), "--mutate"])]);
        const ok = a.code === 0 && has(a, /^PASS mutate .*toy-deny\.ts:[0-9]+ ask — killed/m) && has(a, /^PASS mutate .*toy-stop\.ts:[0-9]+ block — killed by .*block-json\.json/m) && b.code !== 0 && has(b, /^FAIL mutate plugins\/g\/src\/hooks\/g\.ts:[0-9]+ deny — survives/m);
        return { ok, out: both(a, b) };
      },
    },
    {
      // a fix commit's new fixture must fail on the merge-base hook
      name: "red on base: a fix fixture that fails on the base hook passes, one that passes there fails",
      run: async () => {
        const r = robRepo(st);
        git(r, "checkout", "-q", "good");
        const a = await runner(["--root", r, "--red-on-base", "main"]);
        git(r, "checkout", "-q", "bad");
        const b = await runner(["--root", r, "--red-on-base", "main"]);
        return { ok: a.code === 0 && has(a, /^PASS red-on-base .*1 of 1 new fixture/m) && b.code !== 0 && has(b, /^FAIL red-on-base .*none of its 1 new fixture/m), out: both(a, b) };
      },
    },
    {
      name: "red on base: a fix that reached the base by another commit passes",
      run: async () => {
        const r = robRepo(st);
        git(r, "checkout", "-q", "-b", "split", "main");
        git(r, "checkout", "good", "--", "plugins", "tests");
        git(r, "commit", "-q", "-m", "fix(selftest): deny shred (split out)");
        git(r, "checkout", "-q", "good");
        git(r, "merge", "-q", "--no-edit", "split");
        const o = await runner(["--root", r, "--red-on-base", "split"]);
        return { ok: o.code === 0 && has(o, /^PASS red-on-base .*same as the base/m), out: both(o) };
      },
    },
    {
      name: "red on base: a clone without the base ref skips (the bad branch would fail)",
      run: async () => {
        const r = robRepo(st);
        const o = await runner(["--root", r, "--red-on-base", "no-such-ref"]);
        return { ok: o.code === 0 && has(o, /^red-on-base: skipped/m), out: both(o) };
      },
    },
  ];
}

/** --self-test: every check, AK_PARALLEL_JOBS at a time, reported in order; exit 1 on any failure. */
export async function selfTest(checks: SelfCheck[] = selfChecks()): Promise<number> {
  const lines = await pool(checks, jobs(), async (c) => {
    let r: { ok: boolean; out: string };
    try {
      r = await c.run();
    } catch (e) {
      r = { ok: false, out: String((e as Error)?.stack ?? e) };
    }
    return r.ok ? `PASS self-test ${c.name}` : `${r.out.replace(/\n+$/, "").split("\n").map((l) => `  | ${l}`).join("\n")}\nFAIL self-test ${c.name}`;
  });
  for (const l of lines) console.log(l);
  const bad = lines.filter((l) => /^FAIL self-test /m.test(l)).length;
  console.log(`run-hook-fixtures self-test: ${lines.length - bad} passed, ${bad} failed`);
  return bad ? 1 : 0;
}

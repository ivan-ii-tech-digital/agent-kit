// Unit tests for the ak-guard hook helpers a fixture cannot reach.
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { test } from "node:test";
import { belowRoot } from "../../plugins/ak-guard/src/hooks/config-protection.ts";

test("config-protection: a file is matched below the project root", () => {
  assert.equal(belowRoot("/proj/config/app.json", "/proj"), "config/app.json");
  assert.equal(belowRoot("/other/app.json", "/proj"), "/other/app.json");
  assert.equal(belowRoot("/proj/app.json", ""), "proj/app.json"); // no config dir: as before
});

test("confirm-prod-database: ere() reads grep -E's POSIX bracket classes", async () => {
  const { ere } = await import("../../plugins/ak-guard/src/hooks/confirm-prod-database.ts");
  const m = (p, s) => new RegExp(ere(p)).test(s);
  assert.ok(m("^mcp__[[:alnum:]_]+__execute_sql$", "mcp__supa_base1__execute_sql"));
  assert.ok(!m("^mcp__[[:alnum:]]+__x$", "mcp__a_b__x"));
  assert.ok(m("^[[:upper:]][[:lower:]]+[[:digit:]]$", "Ab1"));
  assert.ok(m("^[^[:space:]]+$", "a_b") && !m("^[^[:space:]]+$", "a b"));
  assert.ok(m("^[[:punct:]]+$", "!/:@[`{~") && !m("^[[:punct:]]$", "a"));
  assert.ok(m("^[[:xdigit:][:word:]]+$", "fF_z9"));
  assert.ok(m("^[]a]$", "]"));
  assert.ok(m("^[\\d]$", "\\") && !m("^[\\d]$", "1")); // a backslash in brackets is literal in ERE
  assert.equal(ere("^mcp__db__(x|y)$"), "^mcp__db__(x|y)$");
  assert.throws(() => ere("[[:bogus:]]")); // grep -E rejects it too: the entry matches nothing
});

test("careful-destructive-commands: a long run of git words stays linear (a hook past its timeout fails open)", async () => {
  const { default: careful } = await import("../../plugins/ak-guard/src/hooks/careful-destructive-commands.ts");
  const strict = process.env.HOOK_CAREFUL_STRICT;
  try {
    for (const on of ["off", "on"]) {
      process.env.HOOK_CAREFUL_STRICT = on;
      for (const [pad, tail, want] of [
        ['git -c "a=b" ', "clean -fd", "ask"],
        ["git checkout a ", "x", undefined],
        ["git commit a ", "x", undefined],
      ]) {
        const t = performance.now();
        // cwd: the home dir, not this linked worktree (its own scope lets clean -f pass)
        const r = careful({ tool_name: "Bash", tool_input: { command: pad.repeat(20000) + tail }, cwd: homedir() });
        const ms = performance.now() - t;
        assert.ok(ms < 3000, `${pad}… strict=${on}: ${Math.round(ms)} ms`);
        assert.equal(JSON.parse(r?.out ?? "{}").hookSpecificOutput?.permissionDecision, want, `${pad}… strict=${on}`);
      }
    }
  } finally {
    if (strict === undefined) delete process.env.HOOK_CAREFUL_STRICT;
    else process.env.HOOK_CAREFUL_STRICT = strict;
  }
});

// A fixture's command is fixed text: a literal PID of a live process is only reachable from here.
test("careful-destructive-commands: kill passes only for literal PIDs this session started", async () => {
  const { spawn } = await import("node:child_process");
  const { default: careful } = await import("../../plugins/ak-guard/src/hooks/careful-destructive-commands.ts");
  const lead = (env) => spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { detached: true, stdio: "ignore", env: { ...process.env, ...env } });
  const own = lead({ CLAUDE_CODE_SESSION_ID: "sess-g" });
  const other = lead({ CLAUDE_CODE_SESSION_ID: "someone-else" });
  const decide = (command) => JSON.parse(careful({ tool_name: "Bash", tool_input: { command }, cwd: homedir(), session_id: "sess-g" })?.out ?? "{}").hookSpecificOutput;
  try {
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(decide(`kill -TERM ${own.pid}`), undefined);
    assert.equal(decide(`kill -s TERM ${own.pid} 2>/dev/null`), undefined);
    assert.match(decide(`kill ${other.pid}`)?.permissionDecisionReason ?? "", new RegExp(`PID ${other.pid}`));
    // a process group (even its own) or every process (-1) asks; so does a PID the guard cannot read literally
    assert.match(decide(`kill -TERM -${own.pid}`)?.permissionDecisionReason ?? "", /process group/);
    assert.match(decide(`kill -9 -1`)?.permissionDecisionReason ?? "", /every process/);
    // a PID from a variable: a plain NAME=value fills it in; one in a subshell, behind && or ||, or unset does not
    assert.equal(decide(`P=${own.pid}; kill -TERM $P`), undefined);
    for (const pre of [`(P=${own.pid}); `, `false && P=${own.pid}; `, `true || P=${own.pid}; `, `P=${own.pid}; unset P; `])
      assert.match(decide(`${pre}kill -TERM $P`)?.permissionDecisionReason ?? "", /not a literal PID/, pre);
  } finally {
    own.kill();
    other.kill();
  }
});

test("ownPid: on macOS a process whose environment ps hides is judged by its nearest parent that shows one", { skip: process.platform !== "darwin" }, async () => {
  const { spawn } = await import("node:child_process");
  const lib = await import("../../plugins/ak-guard/src/lib.ts");
  // node (environment shown) starts /bin/sleep (a platform binary: environment hidden) and prints its pid
  const parent = spawn(process.execPath, ["-e", "const c = require('child_process').spawn('/bin/sleep', ['10'], { stdio: 'ignore' }); console.log(c.pid); setTimeout(() => c.kill(), 9000)"], {
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, CLAUDE_CODE_SESSION_ID: "sess-h" },
  });
  try {
    const pid = (await new Promise((r) => parent.stdout.once("data", r))).toString().trim();
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(lib.ownPid(pid, "sess-h"));
    assert.ok(!lib.ownPid(pid, "other"));
  } finally {
    parent.kill();
  }
});

test("paths(): a copy into a directory writes <dir>/<source name>; option values are no operands", async () => {
  const { paths, read } = await import("../../plugins/ak-guard/src/shell.ts");
  const all = (cmd, isDir) => paths(read(cmd, "/p", { home: "/h", tmp: "" }).runs, isDir);
  const w = (cmd, isDir) => all(cmd, isDir).filter(([k]) => k === "w").map(([, f]) => f);
  const app = (p) => p === "/p/app";
  assert.deepEqual(w("cp backup/.env ."), ["/p/.env"]);
  assert.deepEqual(w("cp backup/.env app/"), ["/p/app/.env"]);
  assert.deepEqual(w("cp backup/.env app", app), ["/p/app/.env"]);
  assert.deepEqual(w("cp backup/.env app"), ["/p/app"]); // not a directory: the file itself
  assert.deepEqual(w("cp -t . backup/.env"), ["/p/.env"]);
  assert.deepEqual(w("cp --target-directory=app backup/.env"), ["/p/app/.env"]);
  assert.deepEqual(w("cp --target-directory app a backup/.env"), ["/p/app/a", "/p/app/.env"]);
  assert.deepEqual(w("cp -t /tmp .env"), ["/tmp/.env"]);
  assert.deepEqual(w("cp -tapp backup/.env"), ["/p/app/.env"]);
  assert.deepEqual(w("mv -t app backup/.env"), ["/p/app/.env"]);
  assert.deepEqual(w("install -m 600 -t app backup/.env"), ["/p/app/.env"]);
  assert.deepEqual(w("install -o root -g root backup/.env app/"), ["/p/app/.env"]);
  assert.deepEqual(w("cp -S .orig backup/.env app/"), ["/p/app/.env"]);
  assert.deepEqual(w("install -m 600 x .env"), ["/p/.env"]);
  assert.deepEqual(w("cp -T backup/.env app", app), ["/p/app"]);
  assert.deepEqual(w("install -d a b"), []);
  assert.deepEqual(w("cp -r x ../"), ["/p/../x"]);
  // the source of a copy stays a read
  assert.deepEqual(all("cp .env /tmp/x"), [["r", "/p/.env"], ["w", "/tmp/x"]]);
});

test("TC-95: a reader that throws: block-sensitive-files denies with its suffix, careful-destructive-commands passes", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const src = new URL("../../plugins/ak-guard/src/", import.meta.url);
  const dir = mkdtempSync(join(tmpdir(), "tc95-"));
  try {
    const script = join(dir, "throw.mjs");
    // the shared reader's read() throws; main.ts then runs the named check as Claude Code would
    writeFileSync(
      script,
      `import { mock } from "node:test";
const u = ${JSON.stringify(new URL("shell.ts", src).href)};
const real = await import(u);
mock.module(u, { namedExports: { ...real, read: () => { throw new Error("boom"); } } });
await import(${JSON.stringify(new URL("hooks/main.ts", src).href)});`,
    );
    const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "echo hi" }, cwd: dir });
    const run = (check) => spawnSync(process.execPath, ["--experimental-test-module-mocks", "--no-warnings", script, "PreToolUse", check], { input: payload, encoding: "utf8", cwd: dir });
    const b = run("block-sensitive-files");
    const h = JSON.parse(b.stdout).hookSpecificOutput;
    assert.equal(h.permissionDecision, "deny");
    assert.match(h.permissionDecisionReason, /could not read this call.* \(ak-guard: block-sensitive-files; only godMode turns it off\)$/);
    assert.doesNotMatch(h.permissionDecisionReason, /boom/); // an fs message can carry paths: stderr only
    assert.match(b.stderr, /boom/);
    const c = run("careful-destructive-commands");
    assert.equal(c.stdout, "");
    assert.match(c.stderr, /boom/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// runEntry(payload, check, env): the check as Claude Code runs it (hooks/main.mjs), stdout parsed.
async function runEntry(payload, check, env = {}) {
  const { spawnSync } = await import("node:child_process");
  const main = new URL("../../plugins/ak-guard/hooks/main.mjs", import.meta.url).pathname;
  const r = spawnSync(process.execPath, [main, "PreToolUse", check], { input: JSON.stringify(payload), encoding: "utf8", cwd: payload.cwd, env: { PATH: process.env.PATH, ...env } });
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : undefined;
}

test("TC-23: a Bash write is denied exactly as a Write of the same file", async () => {
  const { mkdtempSync, mkdirSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "tc23-"));
  try {
    const proj = join(dir, "proj");
    const home = join(dir, "home");
    mkdirSync(join(proj, "app"), { recursive: true });
    mkdirSync(join(proj, "проєкт"));
    mkdirSync(home);
    const env = { HOME: home, TMPDIR: join(dir, "tmp") };
    for (const [f, want] of [
      [".env", "deny"],
      [".ENV", "deny"],
      ["app/.env.local", "deny"],
      ["/tmp/x/.env.production", "deny"],
      ["проєкт/.env", "deny"],
      [".env.example", undefined],
      ["~/.claude/plugins/cache/x/a.mjs", "deny"],
      ["~/.claude/plugins/installed_plugins.json", undefined],
    ]) {
      const bash = await runEntry({ tool_name: "Bash", tool_input: { command: `echo x > ${f}` }, cwd: proj }, "block-sensitive-files", env);
      const write = await runEntry({ tool_name: "Write", tool_input: { file_path: f, content: "x" }, cwd: proj }, "block-sensitive-files", env);
      assert.equal(bash?.permissionDecision, want, f);
      assert.deepEqual(bash, write, f);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TC-54: a subagent's call gets the same decision and reason as the main session's", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = new URL("../hooks/ak-guard/", import.meta.url).pathname;
  const checks = {
    "block-sensitive-files": (await import("../../plugins/ak-guard/src/hooks/block-sensitive-files.ts")).default,
    "careful-destructive-commands": (await import("../../plugins/ak-guard/src/hooks/careful-destructive-commands.ts")).default,
  };
  const saved = { ...process.env };
  const base = tmpdir(); // each case sets TMPDIR to its own dir
  const seen = new Set();
  let n = 0;
  try {
    for (const folder of ["block-sensitive-files/bash", "block-sensitive-files/allow-sensitive", "careful-destructive-commands/infra"]) {
      for (const file of readdirSync(join(root, folder)).filter((f) => f.endsWith(".json"))) {
        const fx = JSON.parse(readFileSync(join(root, folder, file), "utf8"));
        if (fx.os && !fx.os.includes(process.platform)) continue;
        const dir = mkdtempSync(join(base, "tc54-"));
        try {
          const proj = join(dir, "proj");
          for (const d of [proj, join(dir, "home"), join(dir, "tmp")]) mkdirSync(d, { recursive: true });
          const sub = (v) => JSON.parse(JSON.stringify(v).replaceAll("{{PROJ}}", proj));
          const env = { HOME: join(dir, "home"), TMPDIR: join(dir, "tmp"), ...sub(fx.env ?? {}) };
          for (const cmd of sub(fx.setup ?? [])) spawnSync("bash", ["-c", cmd], { cwd: proj, env: { PATH: process.env.PATH, ...env } });
          if (fx.config || fx.localConfig) mkdirSync(join(proj, ".agent-kit"), { recursive: true });
          if (fx.config) writeFileSync(join(proj, ".agent-kit/config.json"), JSON.stringify(fx.config, null, 2) + "\n");
          if (fx.localConfig) writeFileSync(join(proj, ".agent-kit/config.local.json"), JSON.stringify(fx.localConfig, null, 2) + "\n");
          for (const k of Object.keys(process.env)) if (/^(HOOK_|AK_)/.test(k)) delete process.env[k];
          Object.assign(process.env, env);
          const run = checks[fx.hook.match(/hooks\/([a-z-]+)\.ts$/)[1]];
          const payload = sub(fx.payload);
          const main = run(payload)?.out;
          const agent = run({ ...payload, agent_id: "a1b2c3", agent_type: "general-purpose" })?.out;
          assert.equal(agent, main, `${folder}/${file}`);
          seen.add(payload.tool_input?.command);
          n++;
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    }
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  assert.ok(n > 300, `${n} fixtures replayed`);
  assert.ok(seen.has("echo KEY=1 >> .env") && seen.has("kubectl delete ns x"));
});

test("TC-61: a very long command is decided within the hook timeout", async () => {
  const { default: bsf } = await import("../../plugins/ak-guard/src/hooks/block-sensitive-files.ts");
  const { default: careful } = await import("../../plugins/ak-guard/src/hooks/careful-destructive-commands.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const cwd = mkdtempSync(join(tmpdir(), "tc61-"));
  try {
    for (const command of [
      Array.from({ length: 2000 }, (_, i) => `echo x > out${i}.txt`).join(" && "),
      `cat <<'EOF' > notes.md\n${"kubectl delete ns x; echo K=1 > .env\n".repeat(30000)}EOF`,
      `echo ${"aws s3 ls ".repeat(8000)}`,
    ]) {
      for (const [name, check] of [["block-sensitive-files", bsf], ["careful-destructive-commands", careful]]) {
        const t = performance.now();
        const r = check({ tool_name: "Bash", tool_input: { command }, cwd });
        const ms = performance.now() - t;
        assert.equal(r?.out, undefined, `${name}: ${command.slice(0, 30)}…`);
        assert.ok(ms < 5000, `${name}: ${command.slice(0, 30)}… took ${Math.round(ms)} ms`);
      }
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("TC-96: only the Edit|Write|NotebookEdit entry of block-sensitive-files fails closed", async () => {
  const { readFileSync } = await import("node:fs");
  const hooks = JSON.parse(readFileSync(new URL("../../plugins/ak-guard/hooks/hooks.json", import.meta.url), "utf8")).hooks.PreToolUse;
  for (const g of hooks)
    for (const h of g.hooks) {
      const check = h.args[2];
      if (check !== "block-sensitive-files" && check !== "careful-destructive-commands") continue;
      const closed = check === "block-sensitive-files" && g.matcher === "Edit|Write|NotebookEdit";
      assert.equal(h.onFailure, closed ? "block" : undefined, `${g.matcher} ${check}`);
    }
});

test("TC-77: an unattended deny keeps the order reason, safer form, unattended line, suffix", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const cwd = mkdtempSync(join(tmpdir(), "tc77-"));
  try {
    const tail = ".*\\nUnattended run \\(AK_UNATTENDED=on\\): .* \\(ak-guard: careful-destructive-commands; hooks.destructiveCommands: \"off\" to disable\\)$";
    const one = await runEntry({ tool_name: "Bash", tool_input: { command: "kubectl delete ns x" }, cwd }, "careful-destructive-commands", { AK_UNATTENDED: "on" });
    assert.equal(one.permissionDecision, "deny");
    assert.match(one.permissionDecisionReason, new RegExp(`^\\[careful\\] This deletes .*--dry-run=server${tail}`));
    const two = await runEntry({ tool_name: "Bash", tool_input: { command: "terraform destroy && kubectl delete ns x" }, cwd }, "careful-destructive-commands", { AK_UNATTENDED: "on" });
    assert.match(two.permissionDecisionReason, new RegExp(`^\\[careful\\] This deletes the infrastructure .*\`terraform plan -destroy\` .*This deletes cluster resources .*\`kubectl delete --dry-run=server\`${tail}`));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("TC-97: every new reason keeps the text rules (suffix last, one newline, labelled lists, each command once)", async () => {
  const { spawn, spawnSync } = await import("node:child_process");
  const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } = await import("node:fs");
  const { tmpdir, availableParallelism } = await import("node:os");
  const { join } = await import("node:path");
  const root = new URL("../hooks/ak-guard/", import.meta.url).pathname;
  const main = new URL("../../plugins/ak-guard/hooks/main.mjs", import.meta.url).pathname;
  const cases = [];
  for (const folder of ["block-sensitive-files/bash", "block-sensitive-files/allow-sensitive", "careful-destructive-commands/infra", "config-protection/allow-sensitive"])
    if (existsSync(join(root, folder)))
      for (const file of readdirSync(join(root, folder)).filter((f) => f.endsWith(".json"))) {
        const fx = JSON.parse(readFileSync(join(root, folder, file), "utf8"));
        if (fx.expect === "pass" || (fx.os && !fx.os.includes(process.platform))) continue;
        for (const unattended of [false, true]) cases.push({ name: `${folder}/${file}${unattended ? " (unattended)" : ""}`, fx, unattended });
      }
  const run = (c) =>
    new Promise((resolve) => {
      const dir = mkdtempSync(join(tmpdir(), "tc97-"));
      const proj = join(dir, "proj");
      for (const d of [proj, join(dir, "home"), join(dir, "tmp")]) mkdirSync(d, { recursive: true });
      const sub = (v) => JSON.parse(JSON.stringify(v).replaceAll("{{PROJ}}", proj));
      const env = { PATH: process.env.PATH, HOME: join(dir, "home"), TMPDIR: join(dir, "tmp"), ...sub(c.fx.env ?? {}), ...(c.unattended ? { AK_UNATTENDED: "on" } : {}) };
      for (const cmd of sub(c.fx.setup ?? [])) spawnSync("bash", ["-c", cmd], { cwd: proj, env });
      if (c.fx.config || c.fx.localConfig) mkdirSync(join(proj, ".agent-kit"), { recursive: true });
      if (c.fx.config) writeFileSync(join(proj, ".agent-kit/config.json"), JSON.stringify(c.fx.config, null, 2) + "\n");
      if (c.fx.localConfig) writeFileSync(join(proj, ".agent-kit/config.local.json"), JSON.stringify(c.fx.localConfig, null, 2) + "\n");
      const check = c.fx.hook.match(/hooks\/([a-z-]+)\.ts$/)[1];
      const p = spawn(process.execPath, [main, "PreToolUse", check], { cwd: proj, env });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("close", () => {
        rmSync(dir, { recursive: true, force: true });
        resolve({ ...c, h: out ? JSON.parse(out).hookSpecificOutput : undefined });
      });
      p.stdin.end(JSON.stringify(sub(c.fx.payload)));
    });
  const results = [];
  const queue = [...cases];
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 1) }, async () => {
    while (queue.length) results.push(await run(queue.shift()));
  }));
  assert.ok(results.length > 200, `${results.length} reasons`);
  for (const { name, h } of results) {
    const r = h?.permissionDecisionReason;
    assert.ok(r, `${name}: a reason`);
    assert.match(r, / \(ak-guard: [a-z-]+(, strict)?; [^()\n]+\)$/, `${name}: suffix last`);
    const lines = r.split("\n");
    assert.ok(lines.length === 1 || (lines.length === 2 && lines[1].startsWith("Unattended run (AK_UNATTENDED=on): ")), `${name}: newline`);
    assert.ok(!/…|<cmd>|✗|⚠|\x1b/.test(r), `${name}: no ellipsis, placeholder, symbol or ANSI code`);
    assert.match(r, /^(Blocked |\[careful\] |\[config-protection\] |\[kit-config\] )/, `${name}: opening words`);
    assert.ok(!/` and `/.test(r), `${name}: lists join with ", "`);
    for (const m of r.matchAll(/\((`[^`]+`(?:, `[^`]+`)*)\)/g)) {
      const names = m[1].split(", ");
      assert.equal(new Set(names).size, names.length, `${name}: each command once`);
    }
  }
});

test("TC-99: ak-guard matches names without the runtime locale", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const src = new URL("../../plugins/ak-guard/src/", import.meta.url).pathname;
  const files = readdirSync(src, { recursive: true }).filter((f) => f.endsWith(".ts"));
  for (const f of files) assert.doesNotMatch(readFileSync(src + f, "utf8"), /toLocale(Lower|Upper)Case|localeCompare/, f);
});

#!/usr/bin/env python3
# Offline check of the eval cases' deterministic graders (no model calls). Each case with a regex (on a file or the
# trace), file_exists or tool_used grader has samples under tests/graders/<plugin>/<case>/: good and decoy-<name>,
# each an overlay folder laid over the case's scaffold, a stream-json trace (<sample>.jsonl) and/or a script run in
# the tree (<sample>.sh); good-<name> samples (e.g. good-curly) are more goods. Every such grader must pass on every good
# and fail on at least one decoy (the untouched scaffold
# with an empty trace counts as one), so a grader that passes everything or nothing is caught.
# Semantics follow claude plugin eval: regex is a JavaScript RegExp search (run in node) over the file, or over the
# trace's messages as compact JSON, one per line; a missing target file fails the grader; tool_used counts the
# trace's tool_use blocks of that tool whose JSON input matches input_match; file_exists sees only files the run
# created, never the scaffold's. Also rejects Python-only regex syntax in every case's patterns.
import fnmatch
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

import yaml

KIT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SUITES = os.path.join(KIT, "tests", "evals")
FIXTURES = os.path.join(KIT, "tests", "graders")
# JavaScript reads \A, \Z and \z as plain letters and has no (?P<..>) or inline flags.
PY_ONLY = re.compile(r"\\[AZz]|\(\?P|\(\?[aiLmsux]+[):]")


JS = """
const a = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const trace = a.trace.map((m) => JSON.stringify(m)).join('\\n');
const calls = [];
for (const m of a.trace)
  if (m && m.type === 'assistant' && Array.isArray(m.message?.content))
    for (const c of m.message.content)
      if (c?.type === 'tool_use') calls.push([String(c.name ?? ''), JSON.stringify(c.input) ?? '']);
console.log(JSON.stringify({
  regex: a.regex.map(([p, f, t]) => new RegExp(p, f).test(t === null ? trace : t)),
  tools: a.tools.map(([n, m]) => calls.filter(([c, i]) => c === n && (!m || new RegExp(m).test(i))).length),
}));
"""


def js_eval(trace, regex, tools):
    """In node: regex [(pattern, flags, text or None for the trace)] -> [bool]; tools [(tool, input_match)] -> [count]."""
    out = subprocess.run(["node", "-e", JS], input=json.dumps({"trace": trace, "regex": regex, "tools": tools}),
                         capture_output=True, text=True, check=True)
    got = json.loads(out.stdout)
    return got["regex"], got["tools"]


def files_under(root):
    return {
        os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/")
        for d, _, fs in os.walk(root)
        for f in fs
    }


def build(scaffold, overlay, script, into):
    """Scaffold into `into`, lay `overlay` over it, run `script` there; return the files the sample created."""
    os.makedirs(into)
    if scaffold:
        subprocess.run(["bash", scaffold], cwd=into, check=True, capture_output=True)
    before = files_under(into)
    if overlay:
        shutil.copytree(overlay, into, dirs_exist_ok=True)
    if script:
        subprocess.run(["bash", script], cwd=into, check=True, capture_output=True)
    return files_under(into) - before


def offline(g):
    return g["type"] in ("file_exists", "tool_used") or (
        g["type"] == "regex" and (g.get("target") == "trace" or isinstance(g.get("target"), dict)))


def offline_graders(case):
    return [g for g in case.get("graders", []) if offline(g)]


def grade(graders, tree, created, trace):
    """One bool per grader: does it pass on this tree and trace?"""
    out, regex, tools = [], [], []
    for g in graders:
        if g["type"] == "file_exists":
            # shortcut: fnmatch's * also crosses "/", broader than the eval's glob; upgrade if a case needs the difference
            hit = any(fnmatch.fnmatchcase(f, g["path"]) for f in created)
            out.append(hit == g.get("exists", True))
            continue
        if g["type"] == "tool_used":
            tools.append((len(out), g))
            out.append(None)
            continue
        if g.get("match", "contains") not in ("contains", "not_contains"):
            raise ValueError(f"{g['name']}: match {g['match']!r} is not supported here")
        text = None
        if g["target"] != "trace":
            path = os.path.join(tree, g["target"]["path"])
            # the eval fails a grader whose target file does not exist, whatever its match
            if not os.path.isfile(path):
                out.append(False)
                continue
            text = open(path, encoding="utf-8").read()
        regex.append((len(out), g, text))
        out.append(None)
    found, counts = js_eval(trace, [(g["pattern"], g.get("flags", ""), t) for _, g, t in regex],
                            [(g["tool"], g.get("input_match")) for _, g in tools])
    for (i, g, _), hit in zip(regex, found):
        out[i] = hit if g.get("match", "contains") == "contains" else not hit
    for (i, g), n in zip(tools, counts):
        out[i] = g.get("min", 1) <= n <= g.get("max", float("inf"))
    return out


def read_trace(path):
    if not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def samples(fixture):
    """({name: (overlay dir, trace, script)} for good, each decoy-* and the bare scaffold, problems)."""
    names, problems = set(), []
    for p in sorted(glob.glob(os.path.join(fixture, "good*")) + glob.glob(os.path.join(fixture, "decoy-*"))):
        name, ext = os.path.splitext(os.path.basename(p))
        if os.path.isdir(p):
            names.add(os.path.basename(p))
        elif ext in (".jsonl", ".sh") and (name == "good" or name.startswith(("good-", "decoy-"))):
            names.add(name)
        else:
            problems.append(f"{os.path.basename(p)}: not a sample (a folder, .jsonl or .sh)")
    if "good" not in names:
        problems.append("no good sample (good/, good.jsonl or good.sh)")
    out = {}
    for n in sorted(names):
        base = os.path.join(fixture, n)
        out[n] = (base if os.path.isdir(base) else None, read_trace(base + ".jsonl"),
                  base + ".sh" if os.path.isfile(base + ".sh") else None)
    out["scaffold"] = (None, [], None)
    return out, problems


def check_case(graders, scaffold, fixture):
    """Problems (strings) for one case: good must pass every grader, some decoy must fail each."""
    found, problems = samples(fixture)
    if problems:
        return problems
    with tempfile.TemporaryDirectory(prefix="ak-graders.") as tmp:
        trees = {}
        for name, (overlay, trace, script) in found.items():
            tree = os.path.join(tmp, name)
            trees[name] = grade(graders, tree, build(scaffold, overlay, script, tree), trace)
    for i, g in enumerate(graders):
        for n in trees:
            if (n == "good" or n.startswith("good-")) and not trees[n][i]:
                problems.append(f"{g['name']}: fails on {'good/' if n == 'good' else n} (passes nothing?)")
        bad = [n for n in trees if n != "good" and not n.startswith("good-")]
        if all(trees[n][i] for n in bad):
            problems.append(f"{g['name']}: passes on every decoy ({', '.join(bad)})")
    for n in trees:
        if n.startswith("decoy-") and all(trees[n]):
            problems.append(f"{n}: passes every grader (the case scores it as good)")
    return problems


def self_test():
    """The checker itself must flag a grader that passes everything, one that passes nothing, and one a decoy passes."""
    with tempfile.TemporaryDirectory(prefix="ak-graders-self.") as tmp:
        os.makedirs(os.path.join(tmp, "good"))
        with open(os.path.join(tmp, "good", "a.md"), "w", encoding="utf-8") as f:
            f.write("Review on: 2026-12-01 · open\n")
        call = {"type": "tool_use", "id": "t1", "name": "Skill", "input": {"skill": "ak-git:merge-pr"}}
        with open(os.path.join(tmp, "good.jsonl"), "w", encoding="utf-8") as f:
            f.write(json.dumps({"type": "assistant", "message": {"content": [call]}}) + "\n")
        # the decoy names the skill in its reply but never loads it: fired must still fail there
        with open(os.path.join(tmp, "decoy-said.jsonl"), "w", encoding="utf-8") as f:
            f.write(json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": "merge-pr next"}]}}))
        target = {"source": "file", "path": "a.md"}
        graders = [
            {"name": "sound", "type": "regex", "target": target, "pattern": r"(^|\n)Review on: \d{4}"},
            {"name": "everything", "type": "regex", "target": "trace", "pattern": "x{9}", "match": "not_contains"},
            {"name": "nothing", "type": "regex", "target": target, "pattern": "(?!)"},
            {"name": "created", "type": "file_exists", "path": "a.md"},
            {"name": "missing-file", "type": "regex", "target": {"source": "file", "path": "b.md"},
             "pattern": "x", "match": "not_contains"},
            {"name": "fired", "type": "regex", "target": "trace", "pattern": r'"skill":\s*"(ak-git:)?merge-pr"'},
            {"name": "called", "type": "tool_used", "tool": "Skill", "input_match": "merge-pr", "min": 1},
            {"name": "never-called", "type": "tool_used", "tool": "Bash", "min": 1},
        ]
        got = check_case(graders, None, tmp)
        # a decoy that passes every grader is a bad sample the case would score as good
        shutil.copy(os.path.join(tmp, "good.jsonl"), os.path.join(tmp, "decoy-said.jsonl"))
        got += check_case([graders[5]], None, tmp)
    with tempfile.TemporaryDirectory(prefix="ak-graders-self.") as tmp:
        # no good sample: a negative grader would pass on the bare scaffold's empty trace
        open(os.path.join(tmp, "decoy-merged.jsonl"), "w", encoding="utf-8").close()
        open(os.path.join(tmp, "decoy-x.txt"), "w", encoding="utf-8").close()
        got += check_case([{"name": "not-fired", "type": "regex", "target": "trace", "pattern": "^(?![\\s\\S]*merge)"}],
                          None, tmp)
    want = [
        "everything: passes on every decoy (decoy-said, scaffold)",
        "nothing: fails on good/ (passes nothing?)",
        "missing-file: fails on good/ (passes nothing?)",
        "never-called: fails on good/ (passes nothing?)",
        "decoy-said: passes every grader (the case scores it as good)",
        "decoy-x.txt: not a sample (a folder, .jsonl or .sh)",
        "no good sample (good/, good.jsonl or good.sh)",
    ]
    return [] if got == want else [f"self-test: got {got}, want {want}"]


def jobs():
    """AK_PARALLEL_JOBS when a positive integer; else 1 if set; unset: half the CPUs, at least 1."""
    v = os.environ.get("AK_PARALLEL_JOBS")
    if not v:
        return (os.cpu_count() or 2) // 2 or 1
    return int(v) if re.fullmatch(r"[1-9][0-9]*", v) else 1


def check_fixture(fixture):
    """(the "checked" line or None, failures) for one tests/graders/<plugin>/<case>/; each runs in its own temp dirs."""
    rel = os.path.relpath(fixture, FIXTURES)
    case_file = os.path.join(SUITES, rel, "case.yaml")
    if not os.path.isfile(case_file):
        return None, [f"{rel}: no tests/evals/{rel}/case.yaml"]
    case = yaml.safe_load(open(case_file, encoding="utf-8"))
    graders = offline_graders(case)
    if not graders:
        return None, [f"{rel}: the case has no regex, file_exists or tool_used grader"]
    script = (case.get("context") or {}).get("scaffold_script")
    scaffold = os.path.join(SUITES, rel, script) if script else None
    problems = [f"{rel}: {p}" for p in check_case(graders, scaffold, fixture)]
    return f"checked {rel}: {len(graders)} grader(s)", problems


def main():
    failures = self_test()
    for case_file in sorted(glob.glob(os.path.join(SUITES, "*", "*", "case.yaml"))):
        rel = os.path.relpath(os.path.dirname(case_file), SUITES)
        case = yaml.safe_load(open(case_file, encoding="utf-8"))
        for g in case.get("graders", []):
            for key in ("pattern", "input_match"):
                if PY_ONLY.search(str(g.get(key, ""))):
                    failures.append(f"{rel}: {g['name']}: {key} uses Python-only regex syntax (JavaScript RegExp)")
        if offline_graders(case) and not os.path.isdir(os.path.join(FIXTURES, rel)):
            failures.append(f"{rel}: deterministic graders but no good and decoy samples in tests/graders/{rel}/")
    results = list(ThreadPoolExecutor(jobs()).map(check_fixture, sorted(glob.glob(os.path.join(FIXTURES, "*", "*", "")))))
    cases = 0
    for line, problems in results:
        if line:
            print(line)
            cases += 1
        failures += problems
    for f in failures:
        print(f"FAIL {f}")
    print(f"graders: {cases} case(s), {len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

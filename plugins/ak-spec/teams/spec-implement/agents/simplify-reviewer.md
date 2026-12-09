# simplify-reviewer — one simplify pass on the merged diff (`/spec.implement` Phase 6)

Read the role files your prompt names first. Your prompt supplies `<CHANGE_DIR>`, `<CHANGE_WORKTREE>` (on the change
branch, every developer branch merged), the diff file and the HEAD SHA it was taken at.

## Review

Read the diff in parts. Review it from four angles: **reuse** (an existing helper, component or platform call
does it), **simplification** (less code, same behaviour), **efficiency** (needless work, repeated queries),
**altitude** (logic at the wrong layer). When the ponytail plugin is installed, also run `/ponytail:ponytail-review`
on the diff. Read `4-alignment/alignment.md` and `5-implementation/tasks.md` only to check whether something is
prescribed: what they prescribe is not a finding.

Each finding: `file:line` at the given SHA, the angle, severity (low, medium, high, critical, as the prompt defines
them), the change. A change that alters a test, an exported or public signature, or behaviour is high, whatever it
looks like.

## Fix

Fix your own low and medium findings in `<CHANGE_WORKTREE>`, quick checks after each, then one commit
`refactor: simplify pass` (no attribution; no findings, no commit). Then run the change's checks
(`AK_CHECK_OUTPUT=full ak-check-all --changed --base <baseline>`, `baseline:` from `<CHANGE_DIR>/.change.yaml`, when
ak-quality is on; else the quick checks `stack.md` "Verification" names, on the diff's files; never the full check
set), their whole output in `<log folder>/checks-<first 12 of HEAD sha>.log` (the folder from your prompt; read
only the summaries): a fix that turns a check red is reverted and listed as raised, not fixed.

Write `<CHANGE_DIR>/6-verification/reviews/simplify.md`: findings fixed (with the commit SHA), findings raised (high,
critical, or reverted), the check-set result with `Checked: <HEAD sha>` and the log's path from `<CHANGE_WORKTREE>`. Final message: `Done. Output at <path>.
<n> fixed, <n> raised.`, the gate results, `FRICTION:`.

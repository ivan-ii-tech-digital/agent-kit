// Usage: ak-change-progress <CHANGE_DIR>
// The entry status and resume point of /spec.implement (Phase 0), no model tokens. Status: .change.yaml status: on
// the status list (an old word read onto it: specified in-refinement, aligned refined, built code-review, shipped
// released; status_stored: the word as written); planning, backlog or none → inferred (4-alignment/alignment.md:
// refined, else 1-requirements/user-stories.md: in-refinement, else backlog). Progress: the `- <step> · <result> · <sha>` lines under ## Progress of 5-implementation/tasks.md, in order;
// a line whose sha is a commit is done (a later line of the same step replaces it); the first that is not stops the
// scan (missing). Resume: no baseline gate run → Phase 4 step 2; then Phase 4 step 3 (the built seats), 6 after verify
// and merge, 7 after simplify, 8 after review. Prints one JSON object; exit 2 on usage.
import { compact } from "../lib.ts";
import { changeKey, progressSteps, safeSha } from "./_spec-common.ts";
import { entryWord, fromFiles, listWord } from "./_status.ts";
import { fail, isDir, isFile, lines, out, print, real } from "./_spec-io.ts";

const args = process.argv.slice(2);
if (args.length !== 1 || !isDir(args[0])) fail("Usage: ak-change-progress <CHANGE_DIR>", 2);
const dir = real(args[0]);
const key = (k: string) => changeKey(dir, k);

const stored = key("status");
const status = entryWord(stored, isFile(`${dir}/4-alignment/alignment.md`), isFile(`${dir}/1-requirements/user-stories.md`));
const src = fromFiles(listWord(stored)) ? "inferred" : "yaml";
const baseline = key("baseline");
// the skill pastes it into git commands (diff <baseline>..HEAD, --base <baseline>)
if (baseline && !safeSha(baseline)) fail("Error: .change.yaml baseline: is not a commit id (7 to 64 hex digits); fix the line by hand", 1);
const tasks = `${dir}/5-implementation/tasks.md`;
const twb = isFile(tasks) && !baseline;

// the step lines of ## Progress (HTML comments skipped): step, sha, the line
const steps = progressSteps(lines(tasks)).map(([st, , sha, l]) => [st, sha, l]);

const shaOf = new Map<string, string>();
let missing = "";
let last = "";
for (const [step, sha, line] of steps) {
  if (!sha || out(["-C", dir, "cat-file", "-t", sha]).s !== "commit") {
    missing = line;
    break;
  }
  shaOf.set(step, sha);
  last = step;
}
const done = [...shaOf].map(([step, sha]) => ({ step, sha }));
const built = [...shaOf.keys()].filter((s) => s.startsWith("build ")).map((s) => s.slice(6));

const has = (s: string) => shaOf.has(s);
const [phase, step] = !has("baseline gate run")
  ? [4, "2"]
  : has("review")
    ? [8, "1"]
    : has("simplify")
      ? [7, "1"]
      : has("verify and merge")
        ? [6, "1"]
        : [4, "3"];
const why = missing ? `the line whose SHA is missing: ${missing}` : last ? `${last} ${shaOf.get(last)}` : "no Progress line";

print(
  compact({
    status,
    status_source: src,
    status_stored: stored,
    blocked_reason: key("blocked_reason"),
    blocked_loop: key("blocked_loop"),
    baseline,
    tasks_without_baseline: twb,
    done,
    missing,
    resume: { phase, step, ...(phase === 4 && step === "3" ? { built } : {}) },
    say: `Resuming at Phase ${phase} (step ${step}): ${why}`,
  }),
);

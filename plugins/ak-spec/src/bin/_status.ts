// The status list of a change or epic folder (SPEC section 3.6), one function for every reader: the stored status:
// word (new or old), approved:, the Progress lines, the pull request, the merges into the development and production
// branches and the archive, worked out into one status. Old folders are read, never rewritten.

// The list in its order; blocked and wont-do sit outside it.
export const ORDER = [
  "backlog",
  "in-refinement",
  "refined",
  "selected-for-development",
  "in-progress",
  "code-review",
  "ready-for-aqa",
  "aqa-in-progress",
  "aqa-done",
  "done",
  "released",
  "archived",
] as const;
export const NAME: Record<string, string> = {
  backlog: "Backlog",
  "in-refinement": "In Refinement",
  refined: "Refined",
  "selected-for-development": "Selected for Development",
  "in-progress": "In Progress",
  "code-review": "Code Review",
  "ready-for-aqa": "Ready for AQA",
  "aqa-in-progress": "AQA In Progress",
  "aqa-done": "AQA Done",
  done: "Done",
  released: "Released",
  archived: "Archived",
  blocked: "Blocked",
  "wont-do": "Won't Do",
};
// The old words on the new list; planning, like backlog and no key, is read from the files. in-progress and blocked
// are the same word in both. selected-for-development is worked out from approved:, never typed: typed, it reads refined.
const OLD: Record<string, string> = {
  specified: "in-refinement",
  aligned: "refined",
  built: "code-review",
  shipped: "released",
  "selected-for-development": "refined",
};

export const rank = (w: string): number => (ORDER as readonly string[]).indexOf(w);

// listWord(stored): a stored word on the new list; fromFiles(w): planning, backlog, an unknown word or no key, which
// is read from the files as before (entryWord).
export const listWord = (stored: string): string => OLD[stored] ?? stored;
export const fromFiles = (w: string): boolean => w === "backlog" || w === "planning" || !(w in NAME);

// entryWord(stored, aligned, stories): the stored word on the new list, or from the files: 4-alignment/alignment.md
// refined, else 1-requirements/user-stories.md in-refinement, else backlog.
export function entryWord(stored: string, aligned: boolean, stories: boolean): string {
  const w = listWord(stored);
  return fromFiles(w) ? (aligned ? "refined" : stories ? "in-refinement" : "backlog") : w;
}

export interface Facts {
  arch: boolean; // under docs/archive/
  stored: string; // status:
  open: number; // open blocking questions of its clarifications.md
  approved: string;
  pr: string;
  merged: string;
  baseline: string; // the build started from it
  aligned: boolean;
  stories: boolean;
  progress: [string, string][]; // [step, result] of the Progress lines, in order
  changedSince: (sha: string) => string | null; // null: not a commit here; "": no spec file changed since; else the first
}
export interface Delivery {
  word: "" | "done" | "released";
  note: string; // why a pr: or merged: line does not count, else ""
}
export interface Status {
  word: string;
  was: string; // blocked: the status it would have
  open: number; // open blocking questions (shown first)
  details: string[];
  note: string; // the delivery note (status --tsv carries it)
}

// stage(progress, pr): the build stage from the Progress lines, the newest marker wins: `code review` (a round of code
// review starts; the PR is opened as a draft at the first), `review` (the exit review approved; a result starting
// revise or fail does not count), `aqa` started, passed or failed: <ids> (back to in-progress). A pr: line with no
// marker is code-review.
function stage(progress: [string, string][], pr: boolean): { word: string; info: string } {
  let word = "in-progress";
  let info = "";
  for (const [step, res] of progress) {
    if (step === "code review") [word, info] = ["code-review", ""];
    else if (step === "review" && !/^(revise|fail)/i.test(res)) [word, info] = ["ready-for-aqa", ""];
    else if (step === "aqa")
      [word, info] = /^pass/i.test(res) ? ["aqa-done", ""] : /^fail/i.test(res) ? ["in-progress", `agent QA ${res}`] : ["aqa-in-progress", ""];
  }
  if (word === "in-progress" && !info && pr) word = "code-review";
  return { word, info };
}

// folderStatus(facts, deliver): the status of one copy of a folder. Archived beats everything; a merge into the
// production branch is released, into the development branch done; then wont-do and blocked (typed) hold, and an open
// blocking question of its clarifications.md blocks it (computed, never stored); else the stored word, the build stage
// once in-progress or a pr: line exists, and selected-for-development before that when approved: names a commit and no
// spec file changed since. A baseline: line also starts the build stage.
export function folderStatus(f: Facts, deliver: (merged: string, pr: string) => Delivery): Status {
  if (f.arch) return { word: "archived", was: "", open: 0, details: [], note: "" };
  const stored = listWord(f.stored);
  const held = stored === "blocked" || stored === "wont-do";
  let word = entryWord(held ? "" : stored, f.aligned, f.stories);
  const details: string[] = [];
  if (word === "in-progress" || ((f.pr !== "" || f.baseline !== "") && rank(word) < rank("in-progress"))) {
    const s = stage(f.progress, f.pr !== "");
    word = s.word;
    if (s.info) details.push(s.info);
  }
  if (f.approved !== "" && rank(word) < rank("selected-for-development")) {
    // a value that is no commit id is never handed to git, and never printed (it may be pasted into a command)
    const c = /^[0-9a-fA-F]{7,64}$/.test(f.approved) ? f.changedSince(f.approved) : undefined;
    const a = f.approved.slice(0, 7);
    if (c === undefined) details.push("approved: is not a commit id");
    else if (c === null) details.push(`approved: ${a} is not a commit`);
    else if (c !== "") details.push(`approval stale: ${c} changed after ${a}`);
    else word = "selected-for-development";
  }
  const d = deliver(f.merged, f.pr);
  if (d.word) return { word: d.word, was: "", open: 0, details: [], note: "" };
  if (d.note) details.push(d.note);
  if (stored === "wont-do") return { word: "wont-do", was: "", open: 0, details, note: d.note };
  if (stored === "blocked" || f.open > 0)
    return { word: "blocked", was: word, open: f.open, details, note: d.note };
  return { word, was: "", open: f.open, details, note: d.note };
}

// weight(s): how far a copy has come, to pick among copies of one folder (the tree, a worktree, branches): blocked
// weighs what it was and wins a tie; wont-do sits after every build stage, before done.
export const weight = (s: Status): number =>
  s.word === "blocked" ? rank(s.was) * 2 + 1 : s.word === "wont-do" ? rank("aqa-done") * 2 + 1.5 : rank(s.word) * 2;

// show(s, extra): "Code Review (pr: 31 ...)", "Blocked (was In Progress)", "Blocked (2 open questions; was Refined)".
export function show(s: Status, extra: string[] = []): string {
  const q = s.open ? [`${s.open} open question${s.open === 1 ? "" : "s"}`] : [];
  const d = [...q, ...(s.word === "blocked" ? [`was ${NAME[s.was]}`] : []), ...s.details, ...extra];
  return NAME[s.word] + (d.length ? ` (${d.join("; ")})` : "");
}

// tsvState(s): the stored word, with the delivery note when there is one (the ak-archive gate's column).
export const tsvState = (s: Status): string => s.word + (s.note ? ` (${s.note})` : "");

// isDone(word): a dependency counts as Done once merged into the development branch (released, archived too).
export const isDone = (w: string): boolean => w === "done" || w === "released" || w === "archived";

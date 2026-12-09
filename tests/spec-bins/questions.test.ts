// Blocking questions: the Blocks:/State: tag lines of a folder's clarifications.md, ak-roadmap questions (grouped
// phase -> epic -> change -> story, --json), the Blocked status they work out before the build and the unblock once
// every one is answered, and check reporting malformed tag lines.
import { join } from "node:path";
import { ap, bin, commit, g, L, Scn, sed, w } from "./_project.ts";
import { clarQuestions } from "../../plugins/ak-spec/src/bin/_roadmap.ts";

const roadmap = bin("ak-roadmap");
const CR = "docs/changes/CR-1-cart-rounding";
const approve = (P: string, dir: string) => {
  ap(join(P, dir, ".change.yaml"), `approved: ${g(P, "rev-parse", "HEAD")}\n`);
  commit(P, `approve ${dir}`);
};
type Q = { phase: string; epic: string; change: string; dir: string; branch: string; file: string; line: number; question: string; blocks: { story: string; acs: string[] }[] };

// --- questions, status and ready over one project; answering unblocks ---
{
  const s = new Scn();
  const P = s.newproj("questions");
  const f = (r: string) => join(P, r);
  s.do(() => {
    approve(P, CR);
    // written after approval: clarifications.md is no spec file, so the approval holds
    w(f(`${CR}/clarifications.md`), L(
      "# Clarifications: CR-1-cart-rounding", "",
      "## Round 2026-12-09", "",
      "### Q1: Which rounding mode?",
      "Blocks: US-1 (AC-1.1)",
      "State: open", "",
      "Default: half up.", "",
      "### Q2: Show cents at all?",
      "Blocks: US-1",
      "State: answered", "",
      "### Q3: A note that blocks nothing", "",
      "```text",
      "Blocks: US-7",
      "```",
    ));
    w(f("docs/changes/wishlist/clarifications.md"), L("## Q1: Where is the wishlist?", "State: open", "Blocks: US-1"));
    w(f("docs/phases/phase1-mvp/cart/clarifications.md"), L("## Q4: Can a product be removed?", "Blocks: US-2 (AC-2.1)", "State: open"));
    commit(P, "questions");
  });
  s.run(roadmap, "status");
  s.exits("status", 0);
  s.has("an approved change with an open blocking question is Blocked, the count first", "    CR-1-cart-rounding: Blocked (1 open question; was Selected for Development), 1 story");
  s.has("a change without an epic", "  wishlist: Blocked (1 open question; was In Refinement), 1 story");
  s.has("an epic's own clarifications.md", "  EP-1 cart: Blocked (1 open question; was In Refinement), 2 stories");
  s.run(roadmap, "ready");
  s.has("ready: a question-blocked piece waits", "waits  CR-1-cart-rounding  docs/changes/CR-1-cart-rounding/  Blocked (1 open question; was Selected for Development)");
  s.hasnt("ready: never listed", "ready  CR-1-cart-rounding");
  s.run(roadmap, "questions");
  s.exits("questions", 0);
  s.has("grouped phase -> epic -> change -> story, file:line, heading, ACs", L(
    "phase1-mvp",
    "  EP-1 cart",
    "    EP-1",
    "      US-2",
    "        docs/phases/phase1-mvp/cart/clarifications.md:1  Q4: Can a product be removed?  (AC-2.1)",
    "    CR-1-cart-rounding",
    "      US-1",
    "        docs/changes/CR-1-cart-rounding/clarifications.md:5  Q1: Which rounding mode?  (AC-1.1)",
    "changes without an epic",
    "  wishlist",
    "    US-1",
    "      docs/changes/wishlist/clarifications.md:1  Q1: Where is the wishlist?",
  ).trimEnd());
  s.hasnt("an answered question is not listed", "Q2");
  s.hasnt("a tag line in a code fence is not read", "US-7");
  s.run(roadmap, "questions", "--json");
  s.holds("--json: one object per open question, in group order", () => {
    const a = JSON.parse(s.out) as Q[];
    return a.length === 3 && a.map((q) => q.change).join() === "EP-1,CR-1-cart-rounding,wishlist";
  });
  s.holds("--json: the fields of a question", () => {
    const q = (JSON.parse(s.out) as Q[])[1];
    return JSON.stringify(q) ===
      JSON.stringify({ phase: "phase1-mvp", epic: "EP-1", change: "CR-1-cart-rounding", dir: CR, branch: "", file: `${CR}/clarifications.md`, line: 5, question: "Q1: Which rounding mode?", blocks: [{ story: "US-1", acs: ["AC-1.1"] }] });
  });
  s.run(roadmap, "questions", "EP-1");
  s.has("scope EP-n: its changes too", "CR-1-cart-rounding");
  s.hasnt("scope EP-n: nothing outside", "wishlist");
  s.runIn(s.tmp, roadmap, "questions", f(CR), "--json");
  s.holds("an absolute CHANGE_DIR, run from outside the checkout", () => (JSON.parse(s.out) as Q[]).map((q) => q.change).join() === "CR-1-cart-rounding");
  s.run(roadmap, "questions", "wishlist");
  s.hasnt("scope a change: only it", "CR-1-cart-rounding");
  s.has("scope a change", "  wishlist");
  s.do(() => {
    sed(f(`${CR}/clarifications.md`), /^State: open$/, "State: answered");
    commit(P, "answer");
  });
  s.run(roadmap, "status");
  s.has("every question answered: the status it would have, no hand edit", "    CR-1-cart-rounding: Selected for Development, 1 story");
  s.run(roadmap, "ready", "--json");
  s.has("answered: ready lists it again (the approval holds)", '"id":"CR-1-cart-rounding"');
  s.run(roadmap, "questions", "CR-1-cart-rounding");
  s.has("nothing open in scope", "questions: no open blocking question in docs/changes/CR-1-cart-rounding/");
  s.do(() => {
    w(f("docs/changes/wishlist/.change.yaml"), "branch: feat/wishlist\nstatus: in-progress\n");
  });
  s.run(roadmap, "status");
  s.has("an open question blocks during the build too", "  wishlist: Blocked (1 open question; was In Progress), 1 story");
}

// --- a stored block holds as before, its questions answered or not; Won't Do wins over open questions ---
{
  const s = new Scn();
  const P = s.newproj("stored");
  const f = (r: string) => join(P, r);
  s.do(() => {
    w(f("docs/changes/wishlist/.change.yaml"), "branch: feat/wishlist\nstatus: blocked\nblocked_reason: no-progress\n");
    w(f("docs/changes/wishlist/clarifications.md"), L("## Q1: x", "Blocks: US-1", "State: answered"));
    w(f(`${CR}/.change.yaml`), "branch: feat/CR-1-cart-rounding\nstatus: wont-do\n");
    w(f(`${CR}/clarifications.md`), L("## Q1: x", "Blocks: US-1", "State: open"));
    commit(P, "stored blocks");
  });
  s.run(roadmap, "status");
  s.has("a stored block with every question answered holds", "  wishlist: Blocked (was In Refinement), 1 story");
  s.has("Won't Do wins over an open question", "    CR-1-cart-rounding: Won't Do, 1 story");
  s.do(() => sed(f("docs/changes/wishlist/clarifications.md"), /^State: answered$/, "State: open"));
  s.run(roadmap, "status");
  s.has("a stored block names the open questions too", "  wishlist: Blocked (1 open question; was In Refinement), 1 story");
}

// --- check: malformed tag lines and unknown ids are findings, never a crash ---
{
  const s = new Scn();
  const P = s.newproj("malformed");
  s.do(() => {
    w(join(P, `${CR}/clarifications.md`), L(
      "Blocks: US-1", // 1: above any heading
      "## Q1: no parentheses",
      "Blocks: US-1 AC-1.1", // 3
      "State: open",
      "## Q2: a bad state",
      "Blocks: US-1",
      "State: maybe", // 7
      "## Q3: no state", // 8
      "Blocks: US-1",
      "## Q4: an AC of another story",
      "Blocks: US-1 (AC-2.1)", // 11
      "State: open",
      "## Q5: an unknown story",
      "Blocks: US-9", // 14
      "State: open",
      "Blocks: US-1", // 16: a second Blocks line
      "## Q6: a state alone",
      "State: open", // 18
    ));
  });
  s.run(roadmap, "check", "--links", CR);
  s.exits("check --links: malformed tag lines are structural findings", 1);
  const at = (n: number) => `${CR}/clarifications.md:${n}`;
  s.has("a tag line above any heading", `${at(1)}  Blocks: line above any question heading`);
  s.has("Blocks without (AC-...)", `${at(3)}  Blocks: line not read: Blocks: US-n (AC-n.m, ...), ...`);
  s.has("a State that is neither open nor answered", `${at(7)}  State: line not read: State: open or State: answered`);
  s.has("Blocks without a State line (read as open)", `${at(8)}  Blocks: without a State: line (read as open)`);
  s.has("an AC of another story", `${at(11)}  AC-2.1 is not of US-1`);
  s.has("an unknown story", `${at(14)}  blocks CR-1-cart-rounding:US-9: no such id`);
  s.has("a second Blocks line", `${at(16)}  a second Blocks: line in one question`);
  s.has("State without Blocks", `${at(18)}  State: without a Blocks: line`);
  s.run(roadmap, "status");
  s.exits("status still runs", 0);
  s.has("a malformed Blocks line still blocks (fail safe)", "CR-1-cart-rounding: Blocked (5 open questions;");
}

// --- nothing open: text and [] ---
{
  const s = new Scn();
  s.newproj("none");
  s.run(roadmap, "questions");
  s.exits("no question", 0);
  s.has("says so", "questions: no open blocking question in docs/");
  s.run(roadmap, "questions", "--json");
  s.has("an empty array", "[]");
}

// --- a long Blocks: line of unclosed "(" parses in linear time (a 469 KB one took 38 s); over 2000 characters it is
// reported and still blocks ---
{
  const s = new Scn();
  const time = (line: string) => {
    const t = Date.now();
    const r = clarQuestions(L("## Q", line, "State: open"));
    return { ms: Date.now() - t, r };
  };
  s.holds("469 KB of 'US-1 (' within 1 s, reported, still open", () => {
    const { ms, r } = time(`Blocks: ${"US-1 (".repeat(80000)}`);
    return ms < 1000 && r.qs.length === 1 && r.qs[0].open && r.bad.some(([, why]) => why === "Blocks: line over 2000 characters, not read");
  });
}

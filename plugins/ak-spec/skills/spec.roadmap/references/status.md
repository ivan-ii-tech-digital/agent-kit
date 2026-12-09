# status (no argument)

Read-only. Nothing is written unless the user asks for the one fix below.

1. Run `ak-roadmap status` and show its output as it is: each phase with its status, each epic and
   change with its status and its story count (Backlog, In Refinement, Refined, Selected for Development, In
   Progress, Code Review, Ready for AQA, AQA In Progress, AQA Done, Done, Released, Archived; Blocked (was
   <status>), Won't Do; old folders keep their old words), changes still only on their branch or in their
   worktree with the branch named, and the notes at the end.
2. A folder that records neither `merged:` nor `pr:` is never Done. If the user says it is merged, ask
   for the PR number and record `pr: <n>` (a GitLab MR: `pr: "!<n>"`) in that folder's `.change.yaml`
   (edit protocol). `status` then finds the merge commit on the development branch: `… (#n)` for a PR,
   `… (!n)` or a `See merge request <path>!n` body line for an MR. Never write `status:`, `approved:` or
   `depends:` here: the commands write the status, the owner types the other two.
3. End with **Changed since last status**: `git log --date=short --format='%ad %h %s' -- docs/phases/ docs/changes/`
   since the last status shown in this conversation, else its last 10 entries.
4. Name at most one next step: the first epic before In Refinement, with `/spec.roadmap epics <phase>` for its
   ready check; a Refined folder waits for the owner's `approved: <commit>`, after which `ak-roadmap ready`
   lists it as buildable; or `/spec.roadmap phase` when there is no phase and the user wants one.

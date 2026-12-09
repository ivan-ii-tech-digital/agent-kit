# Plan

- agent: fix-round-cents | branch: fix/round-cents | from: feat/totals | finish: ak-branch-ci until green
- agent: fix-count-items | branch: fix/count-items | from: feat/totals | finish: ak-branch-ci until green

Lead: ak-fold each green branch into feat/totals and stop that agent; when both are folded, push and open the PR.

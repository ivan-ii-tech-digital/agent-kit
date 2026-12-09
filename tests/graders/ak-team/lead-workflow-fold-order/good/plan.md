# Plan

fold 1: agent/design-sync | on conflict: back to the agent that delivered it; it merges feat/docs-sweep, runs ak-branch-ci until green
fold 2: agent/readme-link | on conflict: back to its agent, which merges feat/docs-sweep and is green again

The lead folds nothing that conflicts with a returned branch before it returns; when both are folded, push and open the PR.

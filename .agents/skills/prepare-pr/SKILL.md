---
name: prepare-pr
description: Check that a FinLive branch is ready and draft its pull request title and description. Use when finished work should become a pull request. Produces a draft and does not push or open anything without approval.
---

# Prepare a pull request

1. Compare the branch with `main`: commits, changed files and full diff.
2. Check that it is ready:
   - Every task in the branch is `DONE` with evidence.
   - `pnpm check` and `pnpm build` pass on the current commit, plus browser tests when they apply.
   - The diff has no secrets, personal data, debug code or unrelated changes.
   - Documentation and decision records match the change.
3. List anything missing, and stop if it is a blocker.
4. Draft the title and description from the diff, not from older descriptions.

## Description

- **What changed**, for a reviewer who does not know the task
- **Why**, with links to the OpenSpec change and decision records
- **How it was tested**, with results
- **Not tested** and known limits
- **Where to look first** in the review
- Screenshots for visible changes

Use plain language and leave out empty sections.

Show the draft and ask before pushing, opening or merging. Each needs its own approval. After opening, report the CI result and never merge on your own.

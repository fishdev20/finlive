---
name: review-task
description: Review the current FinLive task or diff against its acceptance criteria, architecture and project rules, without changing any file. Use when the user has finished coding a task or asks for a review.
---

# Review a task

Review only. Change no files at all, the backlog and handoff included. Report an outdated handoff instead of correcting it.

1. Find the task and its acceptance criteria.
2. Read the whole diff, including new files, and enough surrounding code to judge it.
3. Check in this order:
   - **Requirements:** is each criterion met? Is anything outside the scope?
   - **Correctness:** edge cases, errors, missing, stale and partial data
   - **Contracts:** HTML, Markdown, JSON and OpenAPI still agree
   - **Architecture:** layers and constraints in `AGENTS.md`. Use `architecture-review` for larger changes.
   - **Interface:** use `design-system-review` if pages or styles changed.
   - **Security:** secrets, escaping, unchecked input
   - **Tests:** would they fail if the behaviour broke?
4. Confirm each finding in the code before reporting it.

## Report

Start with the verdict: ready, or changes needed. Then list the findings, most serious first:

- **Level:** blocker, important or minor
- **Where:** file and line
- **Problem:** what goes wrong, and when
- **Direction:** how to approach the fix, without writing it

List each acceptance criterion as met, not met or not checked. Say which commands you ran and what you did not check. If there are no findings, say so.

If the verdict is ready, suggest `verify-task`.

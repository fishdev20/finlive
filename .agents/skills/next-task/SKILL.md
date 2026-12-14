---
name: next-task
description: Choose the next ready FinLive task and prepare its detailed brief. Use when asked what to work on next or to start the next task. Prepares the work for the user and does not implement it.
---

# Next task

Prepare one task so that the user can start coding.

1. Read `docs/tasks/BACKLOG.md`. If a task is `IN_PROGRESS` or `IN_REVIEW`, say so and ask whether to finish it first.
2. Choose the `READY` task with the highest priority whose dependencies are `DONE`. If there is none, say what is missing, and stop.
3. Check that its files do not overlap with other work in progress.
4. Read the OpenSpec change and the source files involved.
5. Propose the task. When the user agrees, set it to `IN_PROGRESS` with owner and branch, and set it under "Active task".
6. Add the brief under "Task details" in the backlog.

## The brief

- **Objective:** one sentence
- **Why:** the requirement it meets
- **Files:** what to change, with the relevant functions or types
- **Constraints:** rules from `AGENTS.md` and decision records that apply here
- **Suggested order:** three to six steps, each with a result to check
- **Edge cases:** missing, stale and partial data, if it reads provider data
- **Acceptance criteria:** link to the change
- **Verify with:** exact commands

Describe outcomes, not finished code. Do not edit application files. Offer hints and explanations along the way.

---
name: plan-task
description: Split an approved OpenSpec change into FinLive backlog tasks of 30 to 120 minutes. Use when a proposal is ready to become work, or when a backlog item says it still has to be split. Writes planning files only.
---

# Plan tasks

Turn one approved change into small tasks that the user will implement by hand.

## Before you start

- The change needs a proposal, specs and design. If they are missing, use `openspec-propose` first.
- If an open question would change the scope or a public contract, ask the user.
- Phase 3 work also needs the user's approval of the phase.

## Steps

1. Read the change, and the source files it affects. Do not rely on documentation for what the code does today.
2. Split the work so that each task:
   - takes 30–120 minutes,
   - has one result that can be checked,
   - leaves the project working, with `pnpm check` passing,
   - includes its own tests.
3. Order the tasks by dependency. Put shared contracts first.
4. Take the next free `FIN-` number for each task and add a row to `docs/tasks/BACKLOG.md`, including the files it touches.
5. Write the same tasks in the change's `tasks.md`, each starting with its ID. Put acceptance criteria there, and status only in the backlog.
6. Run `openspec validate <change>`.
7. Set a task to `READY` only if it has acceptance criteria and its dependencies are `DONE`.

Do not write implementation code, and do not detail every task now. `next-task` does that just before work starts.

## Report

The task list with estimates and order, the riskiest task, and any decision the user still has to make.

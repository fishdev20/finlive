---
name: verify-task
description: Check with fresh evidence that a FinLive task meets its acceptance criteria, then record the result in the backlog. Use before a task is called done, or before a commit or pull request.
---

# Verify a task

A task is done only when there is evidence from this run.

1. List the acceptance criteria of the task.
2. Choose the checks with `docs/TESTING.md`: always `pnpm check`, plus browser tests and a build when they apply.
3. Run them and read the full result. Browser tests need the lock when other worktrees exist.
4. Match each criterion to evidence: a test, command output or an observation. A passing suite proves only what it tests.
5. Record in `docs/tasks/BACKLOG.md`: command, result, date, and the commit or "uncommitted".

## Result

- **All criteria met:** set the task to `DONE`, tick it in `tasks.md`, and clear "Active task". If it was the change's last task, suggest syncing the specs and archiving.
- **Something failed or could not be checked:** leave the status as it is, report the failure with its output, and say what is needed.

Never write "passes" for a check that was not run. Do not fix the code; report the failure to the user.

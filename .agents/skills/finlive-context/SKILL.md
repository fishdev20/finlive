---
name: finlive-context
description: Load the current state of the FinLive project before doing anything else. Use at the start of a session, when resuming another agent's work, or when asked where the project stands. Read-only.
---

# FinLive context

Build an accurate picture of the project without changing anything.

1. Read `AGENTS.md`, `docs/HANDOFF.md`, `docs/PROJECT_CONTEXT.md` and `docs/tasks/BACKLOG.md`.
2. Check Git: current branch, latest commit, and changed or untracked files.
3. Compare the handoff with Git. List every difference. Git is right, and the handoff may be old.
4. If a task is active, read its OpenSpec change: proposal, design, specs and tasks. Run `openspec list` to see all active changes.
5. Open other documents only if the active task needs them.

## Report

- Phase, branch and commit
- Active task and its status
- Differences between the handoff and Git, or "none"
- Anything blocked
- The exact next action, and who does it

Keep it under 15 lines. Do not start the next action.

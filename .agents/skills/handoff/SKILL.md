---
name: handoff
description: Update docs/HANDOFF.md so that another agent or a new session can continue FinLive work without the conversation history. Use when work stops, when switching between Claude and Codex, or when asked for a handoff.
---

# Handoff

Write the current state for a reader who has seen nothing of this conversation.

1. Collect facts from Git: branch, latest commit, changed and untracked files. Do not write them from memory.
2. Read the active task in `docs/tasks/BACKLOG.md` and correct its status if it is wrong.
3. Overwrite `docs/HANDOFF.md`, and keep all its headings. In a parallel worktree, write `openspec/changes/<change>/handoff.md` instead.
4. Link to specs and decision records. Do not copy them.
5. Write one exact next action: what to do, in which file or with which command, and who does it.

## Rules

- List only checks that were run, with result and date. List the others as not run.
- Put decisions that matter later in `docs/decisions/` and link them.
- No secrets, personal data or conversation text. The repository is public.
- Keep it under 80 lines. It describes now, not history.
- Change no application files, and do not commit unless asked.

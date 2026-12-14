# 0010. Manual implementation with shared agent files

- **Status:** Accepted
- **Date:** 2026-12-14

## Context

The user wants to implement the code and to use both Claude Code and Codex. An earlier setup had each agent implementing in its own worktree, with a coordination board outside Git.

## Decision

- The user implements. Agents plan, explain, review and verify.
- `AGENTS.md` is the only rule file. `CLAUDE.md` imports it.
- Shared skills live in `.agents/skills/`, linked from `.claude/skills/`.
- OpenSpec is the only specification system. Superpowers adds working methods, not a second set of plans.
- State passes between agents through `docs/HANDOFF.md` and `docs/tasks/BACKLOG.md`, in Git.

## Consequences

- Either agent can continue without the other's chat history.
- The policy is an instruction, not a lock. Claude also asks before its edit tools change application files, but that does not cover every shell command.
- The backlog and handoff are useful only if they are kept current.

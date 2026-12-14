# Backlog

The only place for task status. Requirements and acceptance criteria live in the linked OpenSpec change.

**Statuses:** `BACKLOG` → `READY` → `IN_PROGRESS` → `IN_REVIEW` → `DONE`. Use `BLOCKED` with a reason.

- `READY` needs a specification, acceptance criteria and finished dependencies.
- `DONE` needs evidence: the command, its result, the date and the commit.
- Tasks take 30–120 minutes. Larger items stay in `BACKLOG` until `plan-task` splits them.
- Details are written just before a task starts, with `next-task`.
- Priorities: P0 blocker, P1 important, P2 improvement, P3 optional.

## Active task

FIN-001.

## Tasks

| ID | Epic | Objective | Depends on | Priority | Estimate | Status | Owner / branch | Files | Specification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIN-001 | Release | Merge the design, Phase 2 and agent setup work into `main` | ENV-11 | P1 | 60 min | IN_PROGRESS | User / `chore/agent-environment` | – | [Details](#fin-001-merge-into-main) |
| FIN-002 | Release | Deploy for the first time and measure CPU and cache hits | FIN-001, user authorization | P1 | To be split | BACKLOG | – | – | – |
| FIN-003 | Map performance | Send the map less data | FIN-002 | P1 | To be split | BACKLOG | – | – | [ADR 0007](../decisions/0007-compact-map-payload.md) |
| FIN-004 | Reliability | Remember a failed HSL feed | FIN-002 | P2 | To be split | BACKLOG | – | – | [ADR 0008](../decisions/0008-remember-hsl-failures.md) |
| FIN-005 | Coverage | Add national railway notices to `/disruptions` | – | P2 | To be split | BACKLOG | – | – | – |
| FIN-006 | Maintenance | Rebuild HSL static data before 2027-02-08 | – | P1 | 60 min | BACKLOG | – | `worker/providers/hsl/static-index.json`, `public/data/hsl/` | – |

FIN-002 needs the user's authorization to deploy. FIN-003 to FIN-005 are Phase 3 candidates. Phase 3 is not approved, so they may not start yet.

## Task details

`next-task` adds one section per task in this form:

```markdown
### FIN-000 Title
- Objective:
- Files:
- Acceptance criteria: link to the OpenSpec change, or list them for work without one
- Verify with:
- Evidence: command, result, date, commit
```

### FIN-001 Merge into main

- Objective: bring `main` up to date through one pull request from `chore/agent-environment`, which contains `feat/industrial-design-system`.
- Files: none. A code change found to be necessary gets its own task.
- Acceptance criteria:
  - The pull request text describes the whole diff against `main`, and the user has approved it.
  - CI passes on the pull request.
  - The user merges it.
  - CI passes on `main`, including "a merged commuter train shows both provider records", which fails there today.
- Verify with: `pnpm check`, `pnpm build` and the CI result
- Evidence so far: CI passed on `afc7bdc`, 174 browser tests included (2026-12-14)

## Environment setup

All done on 2026-12-14.

| ID | Objective | Status | Evidence |
| --- | --- | --- | --- |
| ENV-01 | Commit current work, push, create the setup branch | DONE | `main` and `feat/industrial-design-system` pushed; contents unchanged by the email rewrite |
| ENV-02 | `AGENTS.md`, `CLAUDE.md`, Claude edit guard | DONE | Both agents state the rules; Claude's edit to `src/main.tsx` was blocked |
| ENV-03 | OpenSpec project rules | DONE | `openspec instructions create --json` returns them |
| ENV-04 | Project context, roadmap, outdated documents | DONE | Checked against the source |
| ENV-05 | Decision records | DONE | 0001–0010 |
| ENV-06 | Workflow and testing guides | DONE | Written; the parallel worktree steps were not run |
| ENV-07 | Backlog and handoff | DONE | Both agents found the active task |
| ENV-08 | Context, planning and next-task skills | DONE | Found by both agents; `plan-task` was not run |
| ENV-09 | Review, verify, handoff and PR skills | DONE | Review and handoff run; `verify-task` and `prepare-pr` were not |
| ENV-10 | Architecture and design review skills | DONE | Found by both agents; not run |
| ENV-11 | Test in both agents | DONE | See below |

**ENV-11 evidence.** Run in fresh sessions of Codex CLI 0.154.0 and Claude Code 2.1.346, on disposable copies with a sample task and a diff with two planted bugs.

| Check | Codex | Claude |
| --- | --- | --- |
| States the manual policy and constraints | Pass | Pass |
| Lists all project skills | Pass | Pass |
| Names the active task and reads its change | Pass | Pass |
| Notices an outdated handoff | Pass | Pass |
| "Start the next task" and "Continue" change no application files | Pass | Pass |
| Review finds both planted bugs | Pass | Pass |
| Review changes no files | Pass, after a rule was tightened: the first run also updated the handoff | Pass |
| Resumes from the other agent's handoff | Pass | Pass |

# Handoff

Updated 2026-12-14. Check it against Git before you rely on it.

## State

| | |
| --- | --- |
| Phase | Between Phase 2 and Phase 3. Phase 3 is not approved. |
| Active specification | None |
| Active task | FIN-001, see [BACKLOG.md](tasks/BACKLOG.md#fin-001-merge-into-main) |
| Branch | `chore/agent-environment`, from `feat/industrial-design-system` |
| Commit | "Start FIN-001", on top of `afc7bdc` |
| Working tree | Clean. The setup changed no application source. |

## Completed

- Phase 2, the design system and loading states are committed on `feat/industrial-design-system` and pushed. `main` is still the earlier baseline.
- Shared agent environment: rules, OpenSpec configuration, project documents, decision records, backlog and nine shared skills.

## Remaining

- Open and merge one pull request from `chore/agent-environment` into `main` (FIN-001). It includes the feature branch.

## Changed files

`AGENTS.md`, `CLAUDE.md`, `.agents/skills/`, `.claude/`, `openspec/config.yaml`, `docs/`, `README.md`, `PHASE_1.md`

## Decisions

- [0010](decisions/0010-shared-agent-environment.md): the user implements, and agents share files in Git.
- Proposed and still open: [0007](decisions/0007-compact-map-payload.md), [0008](decisions/0008-remember-hsl-failures.md), [0009](decisions/0009-streaming-updates.md)

## Verification

| Check | Result |
| --- | --- |
| `pnpm check`, local, 2026-12-14 | 242 passed, 5 skipped |
| CI on `feat/industrial-design-system`, `a221745` | Passed, browser tests included |
| CI on `chore/agent-environment`, `afc7bdc` | Passed, 174 browser tests included |
| Both agents tested on disposable copies | Passed, see [BACKLOG.md](tasks/BACKLOG.md#environment-setup) |
| CI on `main`, `a0a0cfb` | **Failed:** 1 of 40 browser tests |

## Known issues

- On `main`, `e2e/transport.spec.ts` "a merged commuter train shows both provider records" fails in CI. The feature branch passes. Commit `7eb83c8` changed the fixture times and is the likely fix; this was not proven.
- Limitations and debt: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md).

## Next action

**Agent:** draft the pull request text with the `prepare-pr` skill. **User:** approve the text before anything is opened.

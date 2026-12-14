# Git and collaboration

## Default: one task at a time

Work in the main checkout. One agent helps with the active task, and the handoff passes it to the next agent.

| Step | Who | Skill |
| --- | --- | --- |
| Explore and propose | User with agent | `openspec-explore`, `openspec-propose` |
| Split into tasks | Agent | `plan-task` |
| Pick and detail a task | Agent | `next-task` |
| Implement | **User** | – |
| Review | Agent, read-only | `review-task` |
| Verify | Agent | `verify-task` |
| Pull request | User approves | `prepare-pr` |
| Sync specs and archive | Agent, after approval | `openspec-sync-specs`, `openspec-archive-change` |

## Branches and commits

- `feat/FIN-012-short-name`, or `fix/`, `docs/`, `chore/`.
- Commit subject: imperative, plain, no trailing full stop. Put the task ID in the body: `Task: FIN-012`.
- One commit holds one logical change.
- `main` changes only through a pull request with passing CI.

## Parallel work

Use it only for tasks whose files do not overlap.

1. Check the **Files** column of every `IN_PROGRESS` task in the backlog. If files overlap, run the tasks one after the other.
2. Set the owner and branch in the backlog, on the branch that both worktrees start from.
3. Create the worktree:

   ```sh
   git worktree add ../finlive-FIN-012 -b feat/FIN-012-short-name
   cd ../finlive-FIN-012 && pnpm install --frozen-lockfile
   ```

4. Write that worktree's handoff to `openspec/changes/<change>/handoff.md`, not `docs/HANDOFF.md`, so branches do not conflict.
5. Remove the worktree after merging. Check `git status` in it first, and never use `--force` on unmerged work.

**Always run alone:** changes to `shared/domain/`, `src/global.css`, `worker/app.ts`, dependencies, build configuration or a shared specification.

Each worktree keeps its own `node_modules`, `dist` and `.wrangler`. Never link them. Do not copy `.dev.vars`; the app works without the optional key.

Dev servers in parallel need their own port, for example `pnpm dev --port 5183 --strictPort`. Browser tests need the lock in [TESTING.md](TESTING.md#one-run-at-a-time).

## Pull requests

1. Every acceptance criterion has evidence in the backlog.
2. `pnpm check` and `pnpm build` pass, plus `pnpm test:e2e` when it applies.
3. The description says what changed, why, how it was tested and what was not tested.
4. CI is green. It runs the checks, build, bundle checks and browser tests, and never deploys.

Pushing, opening or merging a pull request, and deploying each need the user's approval. The repository is public.

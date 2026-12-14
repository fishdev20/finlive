# Testing

All test data is local. Tests never call a live service.

| Command | Covers | When |
| --- | --- | --- |
| `pnpm check` | Types, lint, unit and integration tests | Every code change |
| `pnpm build` | Production build | Before a pull request, and after browser tests |
| `pnpm test:e2e` | Built app in workerd: pages, themes, accessibility, loading, outage | Pages, styles or public responses changed |
| `pnpm bench:human`, `pnpm bench:tasks` | Payload and correctness on fixtures | Payload or representation changed |
| `pnpm bench:ingest` | CPU in local Node, needs `pnpm snapshots` first | Parsing or merging changed |

First browser run: `pnpm exec playwright install chromium`.

## Where a test belongs

| Level | Directory | Use for |
| --- | --- | --- |
| Unit | `tests/unit/` | Adapters, matching, cache, negotiation, pure functions |
| Integration | `tests/integration/` | The whole Worker app with fake upstreams, including outages |
| Browser | `e2e/` | What a person sees and does |
| Performance | `tests/perf/` | Opt-in measurements |

Cover missing, stale and partial data whenever a change reads provider data. Fixtures and the fixture server are described in the [README](../README.md#testing).

## One run at a time

Browser tests and benchmarks use fixed ports: 4174 (app), 4175 (app with HSL failing) and 4599 (fixture server). With several worktrees, take this lock first:

```sh
(
  lock="$(git rev-parse --path-format=absolute --git-common-dir)/finlive-e2e.lock"
  mkdir "$lock" 2>/dev/null || { echo "Browser tests are already running: $lock" >&2; exit 1; }
  trap 'rmdir "$lock"' EXIT
  pnpm test:e2e
)
```

If a crashed run leaves the lock behind, check that its servers have stopped before you remove it.

**Before any deployment,** run `pnpm build`. Browser tests and benchmarks leave a build in `dist/` that points at the fixture server.

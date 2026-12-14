# Roadmap

**Phase 3 has not started and has no approved specification.** This lists candidates. Each one needs an OpenSpec change before work begins.

## Before Phase 3

1. Merge `feat/industrial-design-system` into `main`.
2. Deploy, once the user authorizes it. Workers Paid is recommended, because the cold live map probably needs more CPU than the Free plan allows.
3. Measure CPU and cache hits on the deployed Worker. The result decides whether candidates 1 and 2 below are needed.

## Phase 3 candidates, in recommended order

| # | Candidate | Why here | Decision |
| --- | --- | --- | --- |
| 1 | Send the map less data | Likely fix for the largest payload | [0007](decisions/0007-compact-map-payload.md) |
| 2 | Remember a failed HSL feed for about 30 s | Removes the outage delay | [0008](decisions/0008-remember-hsl-failures.md) |
| 3 | National railway notices in `/disruptions` | Fills a coverage gap | – |
| 4 | Streaming updates | Only if 10 s polling proves too slow | [0009](decisions/0009-streaming-updates.md) |
| 5 | Stored history | Only if punctuality over time is wanted | – |

Later ideas: a snapshot store shared between isolates, and geometry for individual tracks and platforms.

The order follows [PHASE_2_AUDIT.md](../PHASE_2_AUDIT.md) §13, with measuring moved ahead of Phase 3.

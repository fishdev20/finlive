# Architecture decision records

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-content-negotiation.md) | One URL for HTML, Markdown and JSON | Accepted |
| [0002](0002-unified-vehicle-model.md) | One vehicle model, unknown stays `null` | Accepted |
| [0003](0003-commuter-train-matching.md) | Match commuter trains only on line and exact departure | Accepted |
| [0004](0004-prebuilt-hsl-data.md) | Build HSL names and shapes ahead of time | Accepted |
| [0005](0005-polling-and-isolate-cache.md) | Polling and caching without shared state | Accepted |
| [0006](0006-industrial-design-system.md) | Industrial design system on semantic tokens | Accepted |
| [0007](0007-compact-map-payload.md) | A smaller map payload | Proposed |
| [0008](0008-remember-hsl-failures.md) | Remember HSL failures between requests | Proposed |
| [0009](0009-streaming-updates.md) | Streaming updates | Proposed |
| [0010](0010-shared-agent-environment.md) | Manual implementation with shared agent files | Accepted |

Records 0001–0006 were written on 2026-12-14 for decisions made earlier. **Proposed** means not accepted and not implemented.

To add one, copy the sections of an existing record: Context, Decision, Consequences. Use the next number. To change an accepted decision, write a new record and mark the old one "Superseded by". Only the user accepts a decision.

# 0005. Polling and caching without shared state

- **Status:** Accepted, implemented
- **Date:** 2026-12-11, recorded 2026-12-14

## Context

Positions change every few seconds. Workers isolates do not share memory, and one request cannot await another request's I/O.

## Decision

The browser polls every 10 s or slower and pauses in a hidden tab. The Worker caches normalized snapshots in isolate memory, then in the Cache API, and serves stale data when a refresh fails.

## Consequences

- One Worker, with no database, queue or long-lived connection.
- Positions can be more than 10 s old.
- Simultaneous cold requests each call the provider.
- The second cache layer needs a custom domain.
- [0009](0009-streaming-updates.md) would change this decision.

# 0003. Match commuter trains only on line and exact departure

- **Status:** Accepted, implemented
- **Date:** 2026-12-12, recorded 2026-12-14

## Context

Both providers report Helsinki commuter trains and share no identifier. Matching on distance alone could merge two different trains.

## Decision

`worker/services/reconcile.ts` links two records only when the line and the exact scheduled departure from the first station are equal. Distance and unit number can reject a link but never create one. Unclear cases stay separate and carry a warning.

## Consequences

- A wrong merge is unlikely, though it cannot be ruled out from the data.
- Some trains appear twice. In a live check on 2026-12-12, 39 of 50 HSL train records were merged.

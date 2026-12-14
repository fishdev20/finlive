# 0004. Build HSL names and shapes ahead of time

- **Status:** Accepted, implemented
- **Date:** 2026-12-12, recorded 2026-12-14

## Context

HSL's realtime feeds hold identifiers only. Names, modes and shapes are in a 92 MB archive that a Worker cannot load per request.

## Decision

`pnpm build:hsl-static` creates a route and stop index bundled into the Worker, and one geometry file per route served as a static asset. The output is committed.

## Consequences

- No extra runtime request or storage service.
- The data ages. The bundled feed is valid until 2027-02-08, and `/api/sources` reports when it has expired.
- A route missing from the index has `mode: null`.

# 0002. One vehicle model, unknown stays null

- **Status:** Accepted, implemented
- **Date:** 2026-12-12, recorded 2026-12-14

## Context

Digitraffic and HSL describe vehicles differently, and each leaves out different fields. HSL sends no delay at all.

## Decision

`TransitVehicle` in `shared/domain` covers every mode. Rail-only fields sit under `rail`, and `providers` lists the source records. A missing value is `null` and is never estimated.

## Consequences

- Pages, filters and renderers work for all modes.
- HSL vehicles have status `unknown`, so late buses cannot be found.
- Every page must handle `null` visibly.

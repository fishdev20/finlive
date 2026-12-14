# FinLive — Phase 2 checklist (multimodal transport)

Status key: `[x]` done and verified · `[~]` partial, see the note · `[ ]` open · `[-]` not applicable / blocked

## 1. Inspection (Milestone 1)

- [x] Repository, Phase 1 docs and audit reviewed. No Phase 2 functionality existed: no HSL, no Digitransit, no unified vehicles.
- [x] Reusable from Phase 1:
  - Content negotiation
  - Resource document envelope
  - Snapshot cache (TTL, stale-if-error, per-request coalescing, events)
  - Retry/deadline HTTP client
  - Structured request log
  - Markdown/JSON renderers
  - MapLibre map
  - Rail graph
  - Inspector allowlist
  - Fixture server
  - Benchmark harness
- [x] HSL GTFS Realtime feeds verified live (2026-12-12 ~12:00 Helsinki time):

  | Feed | Records | Size | `Cache-Control` |
  | --- | --- | --- | --- |
  | Vehicle positions | 768 vehicles | 93 KB | `max-age=1` |
  | Trip updates | 878 trips, 23,212 stop time updates | 772 KB | `max-age=5` |
  | Service alerts | 12 alerts | 17 KB | `max-age=5` |

  - All three are protobuf, `FULL_DATASET`, and served without compression.
- [x] What the feeds actually contain:
  - **No `route_type`.** Mode must come from static GTFS `routes.txt`.
  - **No `trip_id`.** A trip is identified by route + direction + start date + start time.
  - **No `delay`** in any of the 23,212 stop time updates: times only.
  - **Speed** is in m/s.
  - **Bearing** is present on every vehicle, but 0 is ambiguous (north or not set).
  - **Occupancy** is on 319 of 768 vehicles.
  - **Vehicle label** is on 1 vehicle (the ferry "SUOMENLINNA II").
  - **Coordinates:** one vehicle reported longitude 250.011, so ranges must be validated.
- [x] Modes present in the vehicle feed, by static route type: bus, tram (including light rail 15), metro, commuter train (operator 90), ferry (route 19, Suomenlinna).
- [x] Static HSL GTFS (`hsl.zip`, 92 MB, valid 2026-12-11 → 2027-02-08) holds:
  - 456 routes, with types 0, 1, 4, 109, 701/702/704 and 900,
  - 8,381 stops,
  - shapes.
- [x] Digitransit routing API answers 401 without `digitransit-subscription-key`. No key was available at first, so the client was built and tested against fixtures. A key was added on 2026-12-13.
- [x] `gtfs-realtime-bindings` 3.0.0 uses `protobufjs/minimal`, which has no `eval` or `new Function`. Verified in workerd through the e2e build (§10).
- [x] Commuter-train identity checked live against Digitraffic (§4).

## 2. Architecture decisions

1. **One Worker, modular monolith.**
   - New provider adapters: `worker/providers/hsl` (GTFS-RT plus static index) and `worker/providers/digitransit` (GraphQL).
   - New services: transport, HSL, stops, routes, disruptions.
   - A shared HTTP core, `worker/providers/http.ts`, extracted from the Phase 1 Digitraffic client. The Digitraffic client keeps its API.
2. **Static HSL metadata is prebuilt, not fetched at runtime.** `scripts/build-hsl-static.mjs` turns `hsl.zip` into:
   - a compact route + stop index, bundled into the Worker and parsed once at isolate start,
   - one lazily loaded asset per route at `public/data/hsl/routes/{id}.json`, holding pattern geometry from `shapes.txt` (simplified) and stop sequences.

   This avoids N+1 Digitransit calls for modes, names and shapes, and works without an API key. Cost: the static data must be rebuilt when HSL publishes a new feed.
3. **Digitransit is used where only it can help:** scheduled-vs-realtime departures with delay and headsign at a stop. Without a key, stop departures come from the trip-updates feed: estimated times only, with delay `null`. The response labels which source it used.
4. **`TransportMode` is `train | bus | tram | metro | ferry`.** Phase 1 used `rail`. It was never deployed, so `rail` → `train` is changed in place, and `SCHEMA_VERSION` goes from `1.0` to `2.0`.
5. **The unified vehicle contract is `TransitVehicle`.** Phase 1 `Vehicle` stays as the rail projection behind `/api/trains`. Rail-only fields sit under `rail`, so buses don't carry meaningless train fields.
6. **IDs are provider-prefixed:**

   | Record | ID format |
   | --- | --- |
   | Rail train | `digitraffic-rail:{date}:{number}` (unchanged) |
   | HSL vehicle | `hsl:{operator}/{vehicle}` |
   | HSL stop | `hsl:{stopId}` |
   | HSL route | `hsl:{routeId}` |
   | Rail station as a stop | `digitraffic-rail:{code}` |

   IDs containing `/` are percent-encoded in URLs.
7. **`/transport/trains` stays the Phase 1 rail explorer.** It has rail-only filters, timetables and track routes. The unified explorer is `/transport`; `/transport/{buses,trams,metro,ferries}` are presets of it, and `/transport?mode=train` covers trains. This avoids replacing working, tested Phase 1 functionality.
8. **No cross-request promise sharing.** HSL feeds use the same per-request `SnapshotCache` over the isolate store as rail.

## 3. Providers (Milestone 2)

- [x] Shared HTTP core: timeout, deadline, retry with backoff and jitter, Retry-After, bounded attempts, binary or JSON bodies, observer
- [x] HSL GTFS-RT client: binary decode, per-entity Zod validation, tolerant parsing with rejected counts, provider errors
- [x] HSL normalization: mode from static routes, m/s → km/h, ambiguous bearing, coordinate ranges, occupancy, observed vs fetched time
- [x] Trip updates → vehicle origin, destination and next stop; stop departures (estimated)
- [x] Service alerts → `ServiceAlert` (languages, periods, informed entities)
- [x] Static HSL index build script and committed outputs
- [x] Digitransit GraphQL client: key header, HTTP/GraphQL/partial errors, timeouts, 429, validation, variables, caching. Departures verified live on 2026-12-13; error handling verified against synthetic fixtures only.
- [x] Deterministic fixtures: trimmed real protobuf snapshots, Digitransit JSON fixtures

## 4. Unified engine (Milestone 3)

- [x] Domain contracts: TransportMode, ProviderRef, TransitVehicle, Route, RoutePattern, Stop, Departure, ServiceAlert, TransitNetworkSummary, SpatialQuery
- [x] Commuter-train reconciliation. The rule comes from live data:

  | Check | Live result |
  | --- | --- |
  | Key: line + exact scheduled departure (HSL `startDate` + `startTime` = Digitraffic first scheduled row) | 40 of 47 HSL trains matched uniquely, 0 ambiguous |
  | Distance between matched pairs | median 51 m |
  | Unit number agreement (last two digits) | 33 of 39 checkable pairs agreed directly; all 6 others were Sm4 units that also agree on the last two digits |

  - Unit-number and distance checks only veto a match; they never create one.
  - Ambiguous and conflicting candidates are kept separate and flagged.
- [x] Field precedence for merged records
- [x] Network statistics count a merged train once
- [x] Provider caches with independent policies; partial-data indicators
- [x] Spatial: bbox, radius, distance, nearest vehicle or stop (`lat`/`lon` + `sort=distance&limit=1`), cross-provider proximity (reconciliation veto), heading from consecutive positions (`headingFromPositions`, used by the explorer), Douglas–Peucker simplification (static build, 4 m)
- [x] REST: `/api/vehicles`, `/api/vehicles/:id`, `/api/routes`, `/api/routes/:id`, `/api/stops`, `/api/stops/:id`, `/api/stops/:id/departures`, `/api/disruptions`; `/api/network` and `/api/sources` extended

Milestone 3 notes:

- Verified in workerd (`vite preview` of the production build against the fixture server): the GTFS-RT protobuf decoding works in the Workers runtime, and fixture train 1632 merges with HSL 90/1099.
- Bug found and fixed during that check: shared (Cache API) snapshot keys were not namespaced, so a local dev server on the live APIs and the e2e preview on fixtures read each other's snapshots through the shared `.wrangler/state`. Keys are now prefixed with a hash of the upstream URLs and the schema version (`cacheNamespace`).
- Without a Digitransit key, HSL stop departures come from trip-update predictions: no scheduled time, no delay, no headsign, and the response says so.

## 5. Human interface (Milestone 4)

- [x] `/transport` unified explorer:
  - Server-side mode, provider, route and status filters; free-text search.
  - Filters and the selected vehicle are kept in the URL.
  - "In view only" list filter, details panel, follow, MapLibre fullscreen control, pause and refresh.
- [x] Symbol layers:
  - Canvas sprites, one shape per mode: train square, metro square with M, tram diamond, bus circle, ferry triangle, unknown dashed "?".
  - Fill by status, with unknown shown muted.
  - Separate heading arrow, hidden when the heading is unknown.
  - Derived headings (from two consecutive positions) are drawn hollow, so they are not mistaken for provider bearings.
- [x] `/transport/{buses,trams,metro,ferries}` presets (the mode is fixed; a conflicting `?mode=` returns 400)
- [x] `/transport/vehicles/:id`, `/routes`, `/routes/:id`, `/stops/:id`, `/disruptions`
- [x] Network dashboard: counts by mode and provider, coverage, disruptions, provider freshness; disabled sources shown as disabled
- [x] Phase 2 was built in the existing Tactical Print system. It was replaced afterwards, as separate approved work, by the industrial system on branch `feat/industrial-design-system` (see `DESIGN_MIGRATION.md`).
- [~] Reduced polling in a hidden tab relies on TanStack Query's `refetchIntervalInBackground: false` (global config, unchanged from Phase 1). It is not covered by a test.
- [~] Visual check is Playwright screenshots on fixtures (desktop and Pixel 7). There was no manual check on real devices.

## 6. Agent interface (Milestone 5)

- [x] Markdown + JSON for every new page, with partial-data warnings and escaped provider text (unit, integration and e2e tests; a test asserts no representation contains `undefined`)
- [x] Inspector allowlist extended (only same-origin FinLive paths with a fixed query grammar; no arbitrary URLs); Phase 2 presets added
- [x] `/llms.txt`, `/openapi.json` (0.2.0), `/docs` updated; docs state that negotiation selects a representation and does not detect AI clients

## 7. Quality (Milestone 6)

- [x] Unit, integration and Playwright tests. All Phase 1 tests still pass; four Phase 1 expectations were updated for intended Phase 2 changes:
  - the sources list,
  - the cache-reuse paths,
  - the unknown-path example,
  - the benchmark parity key.

  Results:
  - Vitest: 216 passed on 2026-12-12, 242 on 2026-12-13; 5 skipped (opt-in perf tests).
  - Playwright: 31 passed on 2026-12-12; 172 passed on 2026-12-14, including the mobile, theme, accessibility, loading and button tests added since. Current results: `PHASE_2_AUDIT.md` §7.
- [x] Benchmarks: browser vs direct provider vs Markdown vs JSON, on deterministic fixtures (`pnpm bench:human`)
- [x] CPU and payload measurements on live snapshots (`pnpm bench:ingest`, local Node, **not** Workers CPU)
- [x] README, PHASE_2_AUDIT.md
- [x] Production build: Worker 2.16 MB raw, 351 KB gzipped. The bundle check passes: no fixture URL and no key header name in the client.
- [x] Live Digitransit verification (2026-12-13): three stops (bus, tram, metro) served by Digitransit, with the production build running locally in workerd
- [-] Deploy: not done (needs explicit authorization)

## 8. Gaps against the brief (found and closed 2026-12-13)

The sections above follow this file's own summary of the brief. A comparison with the brief itself found these gaps:

- [x] Explorer map (brief §13): stop markers from zoom 13, and an alert picker that highlights the affected routes and stops.
- [x] Vehicle page (§14): route line on a map, the trip's stops, and alerts on the route.
- [x] Agent Inspector (§16): all response headers and the applied filters.
- [x] Request log (§19): `bytes`, `records`, `partial`, `stale` and `invalidRecords`.
- [x] Benchmark (§18): seven questions answered four ways and checked for correctness (`pnpm bench:tasks`, `docs/BENCHMARKS.md`). Compressed sizes are computed, because the local servers do not compress.
- [x] Playwright (§20): provider outage (`e2e/partial.spec.ts`), empty result, and the map following a moving vehicle.
- [x] `PHASE_2_AUDIT.md` (§23): the thirteen sections the brief lists.
- [x] Separate architecture documentation and benchmark report (§23): `docs/ARCHITECTURE.md` and `docs/BENCHMARKS.md`.

Also fixed: `/api/sources` reported Digitransit as `ok` whenever a key was set. It now reports the outcome of the last request.

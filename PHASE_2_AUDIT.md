# FinLive: Phase 2 engineering audit (multimodal transport)

**Date:** 2026-12-12

**Scope:**
- Every item in `PHASE_2.md`, checked against the source code and by running the checks.
- Measurements taken locally:
  - against deterministic fixtures,
  - against live snapshots of Digitraffic and HSL GTFS-RT taken 2026-12-12 at 13:20 UTC (15:20 Helsinki time).
- Nothing was deployed.
- Every figure below says where it was measured. Anything not measured is marked **unverified**.

Priority levels are the same as in Phase 1:

| Level | Meaning |
| --- | --- |
| P0 | Deployment blocker |
| P1 | Important |
| P2 | Improvement |
| P3 | Optional |

---

## 1. Executive summary

The Phase 2 feature set is implemented and works in a local runtime, including workerd:
- HSL buses, trams, metro, commuter trains and ferries.
- One vehicle contract for all modes.
- Conservative commuter-train reconciliation with Digitraffic.
- Routes, stops, departures, disruptions, the multimodal explorer and an extended network page.
- HTML, Markdown and JSON for every new page.

All checks pass:
- typecheck,
- lint,
- 216 unit and integration tests (5 opt-in perf tests skipped),
- 31 Playwright tests,
- the production build,
- both benchmarks.

**No P0 is open in code.** Two P1 items are open:

1. **CPU on the Workers Free plan.**
   - The explorer loads every vehicle: 892 in the live snapshot, about 823 KB of JSON.
   - A cold `/api/vehicles?limit=2000` used ≈ 20 ms of process CPU locally; a warm one used ≈ 6.8 ms.
   - The cold figure is above Free's 10 ms. These are local Node figures, not Workers metrics.
2. **Digitransit is unverified live.**
   - No subscription key was available.
   - The client is tested only against synthetic fixtures.
   - Without a key, stop departures fall back to HSL predictions, which have no delay. The response says so.

**Bugs found and fixed during the phase:**
- (P1) The shared Cache API keys were not namespaced, so a fixture build and a live dev server read each other's snapshots.
- (P2) The Phase 1 benchmark's Markdown/JSON parity check compared the string `"undefined"` on both sides, so it could never fail.

**Recommendation:** go, on a **Workers Paid** plan, once you authorize the deploy. Free is likely to hit the CPU limit on cold explorer requests (§11). Live Digitransit can be enabled later by setting the secret. Until then it stays `disabled` and nothing depends on it.

## 2. Verified coverage

Method: I read the code behind each checklist item and ran the relevant tests. I did not rely on the checkboxes.

| PHASE_2.md area | How it was verified | Result |
| --- | --- | --- |
| HSL GTFS-RT feeds: shape and content | Live requests 2026-12-12 (twice, ~12:00 and 15:20 Helsinki); `pnpm snapshots` | ✔ |
| Protobuf decode in workerd | `vite preview` of the e2e build against the fixture server; Playwright e2e | ✔ |
| Tolerant per-entity parsing, rejected counts, invalid coordinates | Unit tests on synthetic records (missing id, longitude 250.011, no position) | ✔ |
| Normalization: m/s → km/h, bearing 0 → unknown, occupancy, observed time | Adapter unit tests; live: 789 of 789 vehicles parsed, 0 rejected | ✔ |
| Mode from the static route table | Unit and integration tests; live: 2 of 789 vehicles had a route missing from the static index and got `mode: null` | ✔ |
| Commuter-train reconciliation | Unit tests (match, veto by distance, veto by unit number, ambiguous); integration test merging fixture train 1632 with HSL 90/1099; live snapshot (§10c) | ✔ |
| Provider isolation and partial data | Integration tests: HSL down, trip updates down, undecodable feed (502), stale fallback, Digitransit down | ✔ |
| Digitransit client | Unit and integration tests on synthetic fixtures: key header sent only to Digitransit and never logged, GraphQL errors, partial data, 429 | ✔ fixtures / **unverified live** |
| Stop departures without a key | Integration and e2e tests; live: 8 departures at Sörnäinen, `delayKnown: 0`, source `hsl-trip-updates` | ✔ |
| Routes and static geometry | Integration tests read `public/data/hsl/routes`; workerd check through `ASSETS` | ✔ |
| Disruptions and escaping | Integration test with Markdown/HTML in alert text; e2e checks the page renders it literally | ✔ |
| Negotiation parity for every new page | Integration tests on 10 pages; e2e on HTML, Markdown and JSON | ✔ |
| No `undefined` in any representation | `tests/integration/no-undefined.test.ts` | ✔ |
| Explorer: filters in URL, presets, details, pause, follow, merged train | `e2e/transport.spec.ts` (13 tests), desktop and Pixel 7 | ✔ |
| Fullscreen control | Present in code (MapLibre `FullscreenControl`) | Not tested |
| Hidden tab stops polling | Global TanStack Query config `refetchIntervalInBackground: false` (unchanged from Phase 1) | Not tested |
| Inspector allowlist | Unit tests on allowed and refused paths; e2e on Phase 2 presets | ✔ |
| OpenAPI, llms.txt | Unit tests on paths and nullability | ✔ |
| Cache namespacing | Unit tests on `cacheNamespace`; reproduced and fixed in workerd (§3) | ✔ |
| Live Digitransit | No key | **Blocked** |
| Deployed Worker | Not deployed | **Unverified** |

## 3. Critical findings (P0)

None open.

One finding would have been a P0 for testing and is now fixed: **the shared cache keys were not namespaced.**
- During the workerd check, the e2e preview, which should use fixtures, served live data.
- Cause: the L2 Cache API store in `.wrangler/state` is shared by every local workerd process. Keys were built from the resource name only. A dev server on live upstreams and the preview on fixtures therefore wrote and read the same keys.
- In production the same flaw would let two deployments with different upstream settings on one zone share snapshots, and a schema change could read old-schema data.
- **Fix** (`worker/services/index.ts`): `cacheNamespace(config)` hashes `SCHEMA_VERSION` and the upstream URLs into the cache origin. Unit tests cover it, and the e2e suite now passes with a dev server running alongside.

## 4. High-priority findings (P1)

| # | Finding | Status |
| --- | --- | --- |
| P1-1 | **Explorer cost on Free.** `/api/vehicles?limit=2000` is ≈ 20 ms CPU cold and ≈ 6.8 ms warm (local, §10b). Most of the warm cost is serializing ≈ 823 KB of JSON for 892 vehicles. The explorer polls every 10 s while visible. | **Open.** Recommend Paid. A slimmer map projection (position, mode, status, heading, id) is the likely fix but was not built or measured. |
| P1-2 | **Digitransit unverified live.** The API answers 401 without a key, and no key was available. | **Open, blocked.** Disabled by default; nothing depends on it. When a key exists: `wrangler secret put DIGITRANSIT_SUBSCRIPTION_KEY`, then check `/api/sources` and one stop page. |
| P1-3 | Cache keys not namespaced (§3) | Fixed |

## 5. Medium- and low-priority findings (P2/P3)

| # | Level | Finding | Status |
| --- | --- | --- | --- |
| 1 | P2 | **HSL vehicles have no delay.** HSL's trip updates carry predicted times only; none of 23,212 stop time updates had a delay. HSL vehicles therefore have `delaySeconds: null` and status `unknown`. They are never counted as on time. | By design; documented in README, `/llms.txt` and `/docs` |
| 2 | P2 | **Possible duplicates.** In the live snapshot, 4 commuter trains could not be matched safely and stay as two records each. The response carries a warning, and each record has `identity: "conflict"`. | By design (conservative matching) |
| 3 | P2 | **Phase 1 benchmark parity check compared `"undefined"`.** It read `trainNumber`, which the record does not have, so both sides were always equal. | Fixed: uses `vehicleNumber` and fails if a key is missing |
| 4 | P2 | **Static HSL data expires.** The current static feed is valid until 2027-02-08. After that date `/api/sources` reports the static source as expired, but the data is still served. | Documented; rebuild with `pnpm build:hsl-static` |
| 5 | P2 | **Disruptions are HSL only.** Railway traffic notices are not included. | Open (Phase 3 candidate) |
| 6 | P2 | **Static data not fetched at runtime.** A route added by HSL after the build has `mode: null` until rebuilt. 2 vehicles live. | Documented |
| 7 | P3 | Route page freshness showed the static build time instead of the realtime time | Fixed: realtime outcomes listed first |
| 8 | P3 | The metro glyph's "M" leaked into the list's accessible text | Fixed: drawn with CSS `content` |
| 9 | P3 | `fetch-snapshots.mjs` could send the header value `"undefined"` | Fixed |
| 10 | P3 | The fixture server's Digitransit `serviceDay` approximates Helsinki midnight with a fixed UTC+2 offset. Wrong by one hour in summer time; tests only. | Open, tests only |
| 11 | P3 | Hidden-tab polling and the fullscreen control have no test | Open |
| 12 | P3 | The client's main chunk is 636 KB (198 KB gzipped); Vite warns above 500 KB | Open |
| 13 | P3 | CI exists but has never run, because the folder is not a git repository | Open (unchanged from Phase 1) |

## 6. File paths

| Area | Files |
| --- | --- |
| Domain contracts | `shared/domain/transit.ts`, `shared/domain/resource.ts`, `shared/domain/queries.ts` |
| Shared HTTP core | `worker/providers/http.ts` |
| HSL provider | `worker/providers/hsl/{client,gtfs-rt,adapter,static}.ts`, `static-index.json` |
| Digitransit provider | `worker/providers/digitransit/` |
| Services | `worker/services/{hsl-service,transport-service,reconcile,stop-service,route-service,sources}.ts` |
| Cache namespace | `worker/services/index.ts` (`cacheNamespace`, `createDefaultStore`) |
| Documents and rendering | `worker/resources/transport-documents.ts`, `worker/render/markdown.ts` |
| Routes and bindings | `worker/app.ts`, `wrangler.jsonc`, `.dev.vars.example` |
| Discovery | `worker/discovery/{openapi,llms}.ts` |
| Frontend | `src/features/transport/`, `src/features/map/transit-*.ts(x)`, `src/features/network/network-page.tsx`, `src/features/agent/` |
| Static builds | `scripts/build-hsl-static.mjs`, `scripts/build-hsl-fixtures.mjs`, `public/data/hsl/routes/` |
| Fixtures | `tests/fixtures/hsl/`, `tests/fixtures/digitransit/`, `scripts/fixture-server.mjs`, `scripts/lib/gtfs-rt-shift.mjs` |
| Tests | `tests/integration/transport.test.ts`, `tests/integration/no-undefined.test.ts`, `e2e/transport.spec.ts`, `tests/perf/hsl-ingest.test.ts` |

## 7. Root causes and recommended fixes

1. **Explorer cost (P1-1).** The map needs only a few fields per vehicle, but it receives the full `TransitVehicle` records, with providers and identity.
   - Recommended: a compact map endpoint or `fields=` projection, measured before and after.
   - Also possible: a longer TTL for the realtime snapshots.
   - Not done in this phase.
2. **Cache namespace (fixed).** The cache key described *what* was cached but not *where it came from*, and the store was shared. Fixed by putting the source identity and the schema version into the key.
3. **Benchmark parity (fixed).** The check read a field by a name the record does not have, and `undefined === undefined` passed. Fixed by guarding that keys are real values.
4. **No delay from HSL (by design).** Getting delay at runtime needs the schedule, either from Digitransit or from the static GTFS `stop_times` (≈ hundreds of MB, not suitable for a Worker). Digitransit is the path, once a key exists.

## 8. Changes implemented

- **Providers:**
  - HSL GTFS-RT client and protobuf decoding, with tolerant per-entity parsing.
  - Prebuilt HSL static index and per-route geometry.
  - Digitransit GraphQL client.
  - HTTP core shared with Digitraffic.
- **Unified engine:**
  - `TransitVehicle` and the route, stop, departure and alert contracts.
  - Commuter-train reconciliation.
  - Independent cache policies per source.
  - Spatial filters.
  - Network summary across modes.
- **API:**
  - New: `/api/vehicles`, `/api/routes`, `/api/stops`, `/api/disruptions`, each with detail variants, plus `/api/stops/:id/departures`.
  - Extended: `/api/network` and `/api/sources`.
- **Pages, each in HTML, Markdown and JSON:**
  - `/transport`, the mode presets, vehicle, routes, route, stop and disruptions.
  - `/network` gains an "All modes" section.
- **Frontend:**
  - Canvas mode sprites and heading arrows.
  - Derived headings, drawn hollow.
  - Follow, fullscreen, pause and refresh.
  - The new pages.
  - All in the existing Tactical Print style.
- **Agent side:** `/llms.txt`, OpenAPI 0.2.0, `/docs`, and Inspector presets and allowlist.
- **Configuration:**
  - New vars: `HSL_REALTIME_BASE_URL`, `DIGITRANSIT_URL`.
  - New secret: `DIGITRANSIT_SUBSCRIPTION_KEY`.
  - `.dev.vars.example`.
  - An e2e environment on the fixture server.
- **Fixes:** the items in §3 and §5.
- **Tooling:**
  - `pnpm snapshots` now saves the three HSL feeds.
  - New `pnpm bench:ingest` HSL measurements.
  - New scripts `build:hsl-static` and `build:hsl-fixtures`.

## 9. Test and build results (run 2026-12-12, local macOS, Node 22)

| Check | Result |
| --- | --- |
| `pnpm typecheck` (`tsc -b`) | Clean |
| `pnpm lint` | Clean |
| `pnpm test` (Vitest) | 216 passed, 5 skipped (opt-in perf tests), 21 files |
| `pnpm test:e2e` (Playwright, desktop + Pixel 7) | 31 passed |
| `pnpm bench:human` | 6 passed (§10a) |
| `pnpm bench:ingest` (on live snapshots) | Passed (§10b, §10c) |
| `pnpm build` | Passed. Worker 2,156,098 B raw, 350,922 B gzipped. |
| Bundle check | `dist` has no fixture URL (`127.0.0.1:4599`); `dist/client` contains no `subscription-key` string |

Four Phase 1 test expectations were changed, each for an intended Phase 2 change:
- the `/api/sources` list now includes HSL and Digitransit,
- the cache-reuse test covers the new pages,
- the unknown-path example is now `/transport/hovercraft`, because `/transport/{mode}` paths are now real pages,
- the benchmark parity key (§5 #3).

## 10. Actual benchmark results

### 10a. Loading paths (`pnpm bench:human`, deterministic fixtures, local `vite preview`, uncompressed bytes)

| Path | Browser (requests / bytes) | Direct provider (requests / bytes) | Markdown | JSON |
| --- | --- | --- | --- | --- |
| `/transport?mode=tram` | 24 / 2,629,262 | 2 / 38,331 protobuf † | 3,621 B (≈ 896 tok) | 8,162 B (≈ 2,038 tok), 5 trams |
| `/stops/hsl%3A1113131` | 18 / 2,584,482 | 1 / 34,533 protobuf † | 3,293 B (≈ 804 tok) | 7,930 B (≈ 1,975 tok) |
| `/disruptions` | 11 / 875,092 | 1 / 17,324 protobuf | 4,737 B (≈ 1,166 tok) | 5,586 B (≈ 1,394 tok), 6 alerts |
| `/network` | 15 / 887,038 | 2 / 429,997 | 3,850 B (≈ 949 tok) | 8,719 B (≈ 2,178 tok) |
| `/transport/trains` (Phase 1) | 24 / 2,669,600 | 3 / 542,202 | 3,420 B | 9,036 B, 12 trains |
| `/transport/trains/{date}/{n}` (Phase 1) | 18 / 2,528,832 | 3 / 155,301 | 2,901 B | 8,240 B |

- **† The protobuf alone does not answer the question.** Mode, stop names and route names need HSL's static GTFS (`hsl.zip`, ≈ 92 MB), which these numbers do not count. Token counts for protobuf are not given, because it is binary.
- Token counts are estimates (about 4 characters per token).
- The Markdown/JSON parity check passed for every list page.
- **Browser path compared with Phase 1:** `/transport/trains` went from 19 to 24 requests (2.65 → 2.67 MB). This is the cost of the new shared components and lazy route chunks.

### 10b. Server CPU (`pnpm bench:ingest`, live snapshots 2026-12-12 13:20 UTC, local Node 22, **not Workers metrics**)

Snapshot sizes:

| Feed | Size |
| --- | --- |
| HSL vehicle positions | 95,581 B |
| HSL trip updates | 670,632 B |
| HSL service alerts | 17,734 B |

Record counts: 789 HSL vehicles (0 rejected), 864 trips, 13 alerts.

HSL stages (wall time; cold = first call in the process, then median of 25):

| Stage | Cold | Median | p90 |
| --- | --- | --- | --- |
| Decode vehicle positions | 8.74 ms | 1.40 ms | 2.41 ms |
| Trip summaries (decode + reduce trip updates) | 4.48 ms | 0.91 ms | 2.17 ms |
| Service alerts | 1.83 ms | 0.18 ms | |
| Normalize vehicles | 2.11 ms | 0.66 ms | |
| One-stop departure scan | 3.43 ms | 0.71 ms | |

Whole requests through the Hono app. Process CPU, median of 7. "Cold" means an empty realtime cache with station metadata warmed first, the same method as Phase 1.

| Request | CPU | Wall |
| --- | --- | --- |
| Cold `/api/vehicles?limit=2000` (892 vehicles, both providers + reconciliation) | 19.9 ms | 12.5 ms |
| Warm `/api/vehicles?limit=2000` | 6.8 ms | 6.4 ms |
| Cold `/transport` (Markdown) | 12.0 ms | 8.4 ms |
| Warm `/transport` (Markdown) | 2.7 ms | 2.6 ms |
| Cold `/api/disruptions` | 0.7 ms | 0.3 ms |
| Cold `/api/stops/hsl:1113131/departures` | 1.4 ms | 1.4 ms |
| Cold `/api/trains?limit=500` (Phase 1 path, same run) | 5.2 ms | 3.3 ms |
| Warm `/api/trains?limit=500` (Phase 1 path, same run) | 0.7 ms | 0.5 ms |

- Process CPU can exceed wall time because it includes the garbage collector's helper threads.
- The Phase 1 cold trains figure is 5.2 ms here versus 3.6 ms in the Phase 1 audit. The snapshots differ (daytime versus late evening), so the two runs are not directly comparable.

Payload: the explorer's vehicle array was 823,154 B of JSON, 73,131 B gzipped, for 892 vehicles. This is the vehicle array only, without the envelope.

### 10c. Commuter-train reconciliation (same live snapshots)

| Measure | Result |
| --- | --- |
| Unified vehicles | 892 (789 HSL + 142 Digitraffic − 39 merged) |
| HSL commuter-train records | 50 |
| Merged with a Digitraffic train | 39 |
| Ambiguous | 0 |
| Conflict (kept separate, warned) | 4 |
| Median distance between merged pairs | 47 m |

- The remaining HSL train records (50 − 39 merged − 4 conflicts = 7, if each conflict counts one HSL record) had no Digitraffic candidate with the same line and scheduled origin departure, so they stay HSL-only.
- An earlier check at about 12:00 the same day gave 40 of 47 matched, 0 ambiguous, median 51 m (`PHASE_2.md` §4).
- Whether every merge is correct cannot be proven from the data. The check is that distance and unit number never contradicted a merge.

## 11. Free-tier assessment

| Item | Assessment |
| --- | --- |
| CPU, explorer (`/api/vehicles?limit=2000`) | ≈ 20 ms cold / ≈ 6.8 ms warm, local. **Cold likely exceeds Free (10 ms); warm is close.** Unverified on Workers. |
| CPU, Markdown `/transport` | ≈ 12 ms cold / ≈ 2.7 ms warm, local. Cold likely exceeds Free. |
| CPU, stops, disruptions, routes | ≤ 1.4 ms cold, local. Within Free. |
| Subrequests | From reading the code: a cold network or vehicles request makes at most 6 upstream calls (rail GraphQL or 2 REST fallback calls, stations, 3 HSL feeds), each with at most 3 attempts. At most 18, within Free's 50. Not measured. |
| Bundle | 351 KB gzipped, within Free's 3 MB. Of this, the HSL static index is ≈ 157 KB gzipped. |
| Requests per day | An explorer tab polls vehicles every 10 s: ≈ 360 requests per hour. Hidden tabs stop polling (library config, not tested). Free's 100,000 requests per day covers roughly 275 explorer tab-hours. Estimate. |
| Cache API | Still a no-op on `*.workers.dev`; use a custom domain for L2 (unchanged from Phase 1). |

**Verdict:** use **Paid** for the multimodal explorer. On Free, cold explorer requests are likely to hit the CPU limit at least once per cache TTL per isolate. Confirm with the Workers dashboard after the first deploy.

## 12. Remaining deployment blockers

1. **Authorization to deploy.** Not given; nothing was deployed.
2. **Workers plan:** Paid recommended (§11). This is your decision.
3. **Run `pnpm build` immediately before `pnpm deploy`.** `pnpm test:e2e` leaves an e2e build in `dist/`, pointing at the fixture server. The CI bundle check catches this.

Not blockers:
- **Digitransit key:** optional. Without it, stop departures have no delay and say so.
- **HSL static feed expires 2027-02-08:** rebuild before then.

## 13. Final release recommendation

**Go on Workers Paid**, subject to your authorization:
- No P0 is open.
- All local checks pass.
- The one important open performance item (P1-1) is measured and bounded.
- Digitransit is optional and labelled as unverified.

After deploying, verify on the live Worker:
- p50 and p99 CPU for `/api/vehicles?limit=2000` and `/transport` (Markdown),
- that each HSL feed is fetched at most once per TTL per isolate (`upstream` entries in Workers Logs),
- with a Digitransit key: `/api/sources` lists Digitransit as `ok`, and `/stops/hsl%3A1113131` shows scheduled times and delays.

Do not claim, until measured in production:
- perfect deduplication,
- HSL punctuality,
- any historical statistic.

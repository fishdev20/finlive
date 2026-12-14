# FinLive: Phase 2 engineering audit (multimodal transport)

**Date:** 2026-12-13 (first version 2026-12-12)

**Scope:** every item in `PHASE_2.md`, including the eight gaps found when the work was compared with the original brief. Checks ran locally, on fixed test data and on live provider data. **Nothing was deployed**, so nothing here was observed on Cloudflare. Anything not checked is marked **unverified**.

Priorities: **P0** deployment blocker · **P1** important · **P2** improvement · **P3** optional.

Related documents: [architecture](docs/ARCHITECTURE.md) · [benchmark report](docs/BENCHMARKS.md) · [checklist](PHASE_2.md) · [Phase 1 audit](PHASE_1_AUDIT.md)

---

## 1. Implementation summary

FinLive now covers national trains (Digitraffic) and HSL's buses, trams, metro, commuter trains and ferries. Every new page is available as HTML, Markdown and JSON at one address.

- All checks pass: types, lint, 242 unit and integration tests, 172 browser tests and the production build.
- The eight gaps against the brief are closed (§3).
- **No P0 is open.** One P1 is open: the live map probably needs more CPU than the Workers Free plan allows (§11).

**Recommendation:** release on **Workers Paid**, once you authorize the deployment.

## 2. Existing functionality reused

| From Phase 1 | Use in Phase 2 |
| --- | --- |
| Content negotiation, resource documents, Markdown and JSON renderers | Unchanged mechanism; new documents added |
| Railway services, Digitraffic adapter, GraphQL with REST fallback | Unchanged source of trains; the unified engine reads from them |
| Snapshot cache (memory, then Cache API, stale if refreshing fails) | Same cache with policies for the new sources |
| HTTP client (timeouts, retries, deadline) | Moved to `worker/providers/http.ts` and shared by all three providers |
| Train pages, station pages, `/api/trains*`, `/api/stations*` | Same URLs and contracts |
| Railway geometry and route matching | Also draws the line of Digitraffic trains on the live map and vehicle pages |
| App shell, query client, filters in the URL | Same patterns in the new pages |

The design changed after Phase 2 began. The separately approved industrial design (`DESIGN_SYSTEM.md`) replaced Tactical Print across the app, and the new pages use it.

## 3. New functionality implemented

**Data**
- HSL vehicle positions, trip updates and service alerts (protobuf), validated record by record.
- HSL routes, stops and shapes, prebuilt from the static timetable archive.
- Digitransit departures with scheduled times and delay, when a key is set.
- One vehicle model for all modes, and careful matching of commuter trains that both providers report.

**Pages and API**
- Live map for all modes, with a preset per mode. Vehicle, route, stop and disruption pages, and an "All modes" section on `/network`.
- `/api/vehicles`, `/api/routes`, `/api/stops`, `/api/disruptions`, with detail variants and `/api/stops/:id/departures`.
- Updated `/llms.txt`, OpenAPI and Agent Inspector.

**Closed on 2026-12-13, after the comparison with the brief**

| Gap | What was added |
| --- | --- |
| Live map | Stop markers from zoom 13, and an alert picker that highlights the affected routes and stops |
| Vehicle page | Map with the route line, the trip's stops with the next one marked, and alerts on the route |
| Agent Inspector | All response headers and the applied filters |
| Request log | Response size, record count, invalid records, partial and stale answers |
| Benchmark | Seven questions answered four ways, each checked against a reference |
| Browser tests | Provider outage, empty result, the map following a moving vehicle |
| This audit | The sections the brief asks for |
| Documents | `docs/ARCHITECTURE.md`, `docs/BENCHMARKS.md` |

**Interface:** navigation is a dropdown on small screens, and filters and vehicle details open as drawers there. Markers differ by shape as well as colour, and light and dark themes are both supported.

**Bugs found and fixed**

| Level | Bug |
| --- | --- |
| P1 | Cache keys did not include the data source, so a test build and a live server could read each other's data |
| P2 | The Phase 1 benchmark compared `undefined` with `undefined`, so its parity check could never fail |
| P2 | `/api/sources` always reported Digitransit as `ok` when a key was set; it now reports the last request's outcome |
| P2 | The live map jumped back to the selected vehicle at every update, even when not following it |
| P2 | Every vehicle page, trams included, showed the warning about unmatched commuter trains and was labelled "Partial data" |
| P3 | Route pages showed the age of the static data instead of the realtime data |
| P3 | The browser tests would have used a real Digitransit key if one was present locally |

## 4. Files added and modified

| Area | Files |
| --- | --- |
| Domain models | `shared/domain/{transit,resource,queries,models}.ts` |
| Providers | `worker/providers/http.ts`, `worker/providers/hsl/`, `worker/providers/digitransit/` |
| Services | `worker/services/{hsl-service,transport-service,reconcile,stop-service,route-service,trip-stops,network-service,sources,index}.ts` |
| Documents and rendering | `worker/resources/transport-documents.ts`, `worker/render/markdown.ts` |
| Routing, cache, logging | `worker/app.ts`, `worker/cache/cache.ts`, `worker/observability/log.ts` |
| Discovery | `worker/discovery/{openapi,llms}.ts` |
| App: transport pages | `src/features/transport/` |
| App: maps | `src/features/map/` (`transit-map.tsx`, `transit-sprites.ts`, `map-style.ts`, `use-rail-route.ts`) |
| App: Inspector, network | `src/features/agent/`, `src/features/network/network-page.tsx` |
| Static HSL data | `scripts/build-hsl-static.mjs`, `worker/providers/hsl/static-index.json`, `public/data/hsl/routes/` |
| Tests and fixtures | `tests/`, `e2e/{transport,partial,benchmark,benchmark-tasks}.spec.ts`, `scripts/{fixture-server,serve-partial,build-hsl-fixtures}.mjs` |
| Configuration | `wrangler.jsonc`, `.dev.vars.example`, `.dev.vars.e2e`, `playwright.config.ts`, `package.json` |
| Documentation | `README.md`, `PHASE_2.md`, this file, `docs/ARCHITECTURE.md`, `docs/BENCHMARKS.md` |

## 5. Architecture decisions

The reasons are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). In short:

| Decision | Cost |
| --- | --- |
| One vehicle model; missing values stay `null` | HSL vehicles show no delay |
| Commuter trains are merged only on equal line and exact scheduled departure | Some trains can appear twice, with a warning |
| HSL names and shapes are built ahead of time | They age until rebuilt; the current feed is valid until 2027-02-08 |
| Digitransit is optional | Without a key, stop departures have no delay |
| Polling and per-isolate caching, with no shared state | Simultaneous cold requests each call the provider |

## 6. Provider verification results

| Provider | Checked live | Not checked live |
| --- | --- | --- |
| Digitraffic rail | GraphQL and REST give the same summary for 141 trains compared; 50 differed only because GraphQL was newer | – |
| HSL GTFS Realtime | 789 of 789 vehicles parsed, 0 rejected; 2 had a route missing from the static data. No record carries a delay. | A real outage |
| HSL static GTFS | Feed valid 2026-12-11 to 2027-02-08 | – |
| Digitransit | 2026-12-13: stops 1113131 (bus), 1020453 (tram) and 1040602 (metro) returned 20 departures each, with a delay on 20, 10 and 4 of them | GraphQL errors, partial answers, 429 (tested on synthetic data only) |

**Commuter-train matching** (live snapshot, 2026-12-12 13:20 UTC)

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

## 7. Test results

Run 2026-12-13 on macOS with Node 22.

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint` | Clean |
| `pnpm test` | 242 passed, 5 skipped (the performance tests, which are opt-in) |
| `pnpm test:e2e` (desktop and Pixel 7 sizes, production build in workerd) | 172 passed |
| `pnpm bench:human` | 6 passed |
| `pnpm bench:tasks` | 7 passed |
| `pnpm bench:ingest` | 5 passed |

Not tested: polling in a hidden tab, the fullscreen button, two-finger map gestures, and real phones (phone sizes are emulated).

## 8. Build results

| Item | Result |
| --- | --- |
| `pnpm build` | Passed |
| Worker | 2.17 MB, 358 KB gzipped |
| Largest browser files | Map code 1,090 KB (300 KB gzipped), main bundle 741 KB (233 KB gzipped). Vite warns above 500 KB. |
| Test addresses in the production build | None |
| Digitransit key | Found only in two Git-ignored files: `.dev.vars` and the build's copy, `dist/finlive/.dev.vars` |

## 9. Actual benchmark results

Full tables, method and limits are in [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md).

- **Seven questions:** browser, Markdown and JSON all matched the reference answer, on fixed test data.
- **Size:** a Markdown answer was 3.3–5.6 KB in 1 request. A first visit in the browser was 1.0–2.8 MB uncompressed in 10–31 requests. Direct provider access was 17–434 KB, usually without route names.
- **During an HSL outage** each request took about 0.5–0.7 s longer, because failures are not remembered between requests.

Server CPU (local Node on live snapshots, **not Cloudflare's metric**):

| Request | Cold | Warm |
| --- | --- | --- |
| Live map, `/api/vehicles?limit=2000` | 17.5 ms | 7.8 ms |
| `/transport`, Markdown | 11.4 ms | 2.3 ms |
| `/api/trains?limit=500`, GraphQL | 4.7 ms | 0.6 ms |
| `/api/trains?limit=500`, REST fallback | 77.6 ms | 0.5 ms |

## 10. Known limitations

| Level | Limitation |
| --- | --- |
| P1 | The live map loads every vehicle: 823 KB of JSON (73 KB gzipped) for 892 vehicles, every 10 s. A smaller map format is the likely fix; it was not built. |
| P2 | HSL publishes no delay, so HSL vehicles have status `unknown`. Late buses cannot be found. |
| P2 | Some commuter trains can appear twice. The response says so. |
| P2 | An HSL outage slows every request, as described in §9 |
| P2 | Disruptions cover HSL only, not national railway notices |
| P2 | HSL sends some vehicles on routes that its own timetable archive does not list, so they have no mode or line name. On the evening of 2026-12-13 this was 8 of 535: seven on variants of tram line H (`100HA` to `100HM`) and one train (`3002X`). The bundled data was identical to HSL's current archive, so a rebuild does not help. Truly new routes do need a rebuild. |
| P2 | `/api/sources` shows the last Digitransit outcome seen by that cache, so two data centres can differ |
| P3 | The test server's Digitransit day start is one hour off in summer time (tests only) |
| P3 | CI has never run, because the repository has no remote |

## 11. Cloudflare runtime compatibility

| Item | Assessment |
| --- | --- |
| Runtime | The production build runs in workerd, Cloudflare's runtime, in all browser tests. It needs no Node.js compatibility flag. |
| Protobuf decoding | Works in workerd with live and test feeds |
| CPU | A cold live map (17.5 ms) and cold Markdown `/transport` (11.4 ms) are above the Free plan's 10 ms. The REST fallback is far above it. **Unverified on Cloudflare.** |
| Upstream requests | At most 18 for a cold network or vehicle list (6 calls with up to 3 attempts), against Free's limit of 50. Read from the code, not measured. |
| Worker size | 358 KB gzipped, against Free's limit of 3 MB |
| Cache API | Does nothing on `*.workers.dev`; a custom domain is needed for the shared cache |
| Request ownership | Requests share stored data only, never a pending request, as the runtime requires |
| Requests per day | One visible live map makes about 360 vehicle requests an hour. Free allows 100,000 requests a day. Estimate. |

## 12. Remaining deployment blockers

1. **Your authorization.** Not given; nothing was deployed.
2. **The Workers plan.** Paid is recommended (§11).
3. **A fresh `pnpm build` directly before deploying.** The browser tests and two of the benchmarks leave a test build in `dist/`. `pnpm deploy` builds first.

Optional: set the Digitransit key with `wrangler secret put DIGITRANSIT_SUBSCRIPTION_KEY`. Use a new key, not one that has been shared in a chat or a document.

After deploying, check:
- CPU time for `/api/vehicles?limit=2000` and Markdown `/transport` in the Cloudflare dashboard,
- that each HSL feed is fetched at most once per cache period per isolate (`upstream` in the logs),
- that `/stops/hsl%3A1113131` names Digitransit as its source, if the key is set.

## 13. Recommendations for Phase 3

In this order:

1. **Measure the deployed Worker first.** CPU and cache hit rates decide whether the next two items are needed.
2. **Send the map less data,** with only position, mode, status, heading and id.
3. **Remember a failed HSL feed for about 30 s,** as is already done for Digitraffic GraphQL.
4. **Add national railway notices** to `/disruptions`.
5. **Consider streaming** (HSL's MQTT feed) only if 10-second updates prove too slow. It needs a long-lived connection and shared state, so it is a new component, not an extension of this Worker.
6. **Store history** only if punctuality over time is wanted. FinLive has none today and claims none.

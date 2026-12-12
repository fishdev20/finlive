# FinLive: Phase 1 final engineering audit

**Date:** 2026-12-11

**Scope:**
- Every item in `PHASE_1.md`, checked against the source code and by running the app's checks.
- Measurements taken locally:
  - against deterministic fixtures,
  - against live Digitraffic snapshots taken late evening (about 23:30–23:50 Helsinki time).
- Nothing was deployed.
- Every figure below that comes from a measurement says where it was taken. Anything not measured is marked **unverified**.

Priority levels:

| Level | Meaning |
| --- | --- |
| P0 | Deployment blocker |
| P1 | Important |
| P2 | Improvement |
| P3 | Optional |

---

## 1. Executive summary

The Phase 1 feature set is implemented, and it works in a local runtime:
- Typecheck, lint, 108 unit and integration tests, 17 Playwright tests, the production build and both benchmarks pass.

The audit found one blocker and several important defects. All of them are fixed.

**The blocker (P0).** The main live-train view parsed Digitraffic's full `/live-trains` feed: about 7 MB late evening, about 10 MB in daytime. That took about 26 ms of CPU just to parse and validate, and about 53 ms for a cold request. Both figures are local Node measurements. Either one is well over the Workers Free limit of 10 ms per request.
- The fix moves live vehicles to one reduced GraphQL query, about 130–170 KB.
- The same cold request then takes about 3.6 ms locally.
- REST stays as a fallback.

**Important defects (P1), all fixed:**
- Retries had no overall deadline.
- A GraphQL outage would have added 300–550 ms to every request.
- `/api/sources` and train pages triggered the large network-wide feeds.
- The OpenAPI document used a nullability keyword that OpenAPI 3.1 validators ignore.
- The REST-fallback "cancelled" figure did not mean what its description said.

**Open items:**
- CPU has not been measured on a deployed Worker.
- CI exists as a file but has never run.
- Deployment needs your explicit go-ahead.

**Recommendation:** ready to deploy to a Workers Paid plan, or to Free with the caveat below, once you authorize it. After the first deploy, check the real CPU figures in the Workers dashboard.

## 2. Verified coverage

Method: I read the code behind each checklist item and ran the relevant tests. I did not rely on the checkboxes.

| PHASE_1.md area | How it was verified | Result |
| --- | --- | --- |
| Digitraffic endpoints and shapes | Live requests on 2026-12-11; GraphQL schema introspected; snapshots saved with `pnpm snapshots` | ✔ |
| Client: timeout, retry, Retry-After, no retry on 4xx | `tests/unit/client.test.ts`, including new deadline, POST and observer tests | ✔ (deadline added) |
| Tolerant per-record parsing | Unit tests; GraphQL records validated and counted the same way (`graphql.ts:130`) | ✔ |
| Normalization: identity, delay, status, next station | Adapter unit tests; live parity test `tests/perf/graphql-parity.test.ts` on 82 live trains | ✔ (2 defects found and fixed, see 4) |
| Cache: TTL, stale fallback, coalescing | `tests/unit/cache.test.ts`; integration stale and degrade tests | ✔ Coalescing is per request (see 5) |
| REST API, validation, limits, pagination | Integration tests | ✔ |
| Content negotiation | Unit tests, plus manual requests (see "HTTP behaviour" below) | ✔ |
| Markdown and JSON renderers | Integration and e2e parity; new `bench:human` parity check (12/12 trains) | ✔ |
| Frontend pages | Playwright, desktop and Pixel 7 (17 tests) | ✔ |
| Route along track | Graph build and pathfinding timed (see 4) | ✔ (recompute defect fixed) |
| Discovery (`llms.txt`, OpenAPI) | Unit test added for the OpenAPI nullability encoding | ✔ (defect fixed) |
| Security | `pnpm audit`, secrets grep, inspector allowlist and link-scheme review | ✔ |
| CI | No CI existed; workflow added | **Unverified**: never executed |
| Deploy | Not performed | Open |

**HTTP behaviour, checked by hand and by tests:**

| Request | Response |
| --- | --- |
| `HEAD` | Correct headers, empty body |
| `Accept: text/html;q=0, */*` | Markdown |
| `image/png`, `*/*;q=0`, `text/plain` | 406 with `Vary: Accept` and `no-store` |
| `application/*` | JSON |
| No `Accept` header | HTML (`no-cache`) |
| `/api/nope` with `Accept: text/html` | JSON 404, never the SPA |

- Negotiated data responses send `private, max-age=5` and `Vary: Accept`. Shared caches therefore cannot mix representations.
- Static assets bypass negotiation (e2e test).
- The `Link` alternate header now keeps the query string.
- Representation is chosen from `Accept` only. It is content negotiation, not detection of AI agents, and User-Agent is never used. This is now stated in `/llms.txt`.

## 3. Critical findings (P0)

### P0-1: the live-trains ingest exceeds the Workers Free CPU limit. Fixed (the REST fallback still exceeds it).

**Where:**
- `worker/services/railway-service.ts:101` (`vehicles()`)
- Before the fix: `/live-trains` was the only schedule source.

**Measured** (`pnpm bench:ingest`, Node 22, saved live snapshot of 481 trains and 24,546 timetable rows):

| Stage | CPU (local Node) |
| --- | --- |
| `JSON.parse` | 12.4 ms |
| Zod `parseList` | 13.4 ms |
| Ingest total | 26.4 ms |
| Whole cold `/api/trains?limit=500` request | 52.9 ms |

**Root cause:** the summary needs a handful of rows per train, but REST only offers the full timetable of every train.

**Fix** (`worker/providers/digitraffic/graphql.ts`): one GraphQL request returns:
- `latestTrainLocations`, each linked to its train,
- per train, only the first and last row, the last 2 reported rows and the next 6 stopping commercial rows,
- `currentlyRunningTrains` and today's cancelled trains.

**After the fix** (same machine, live GraphQL snapshot of 82 trains):

| Measurement | Value |
| --- | --- |
| Response size | 128–171 KB decoded, ≈ 7–10 KB gzip |
| Ingest | 4.7 ms CPU |
| Cold request | 3.6 ms CPU |
| Warm request | 0.5 ms |

**Not verified:** Workers CPU time. Workers runs the same V8, but a fresh isolate's first run can cost more than in Node.

**Residual risk:** if GraphQL is down, the REST fallback still costs about 53 ms. See section 11.

## 4. High-priority findings (P1)

| ID | Finding | Where | Status |
| --- | --- | --- | --- |
| P1-1 | No overall deadline across retries. With 3 retries and long `Retry-After` values, a request could hang for about 35 s, past what a client waits. | `worker/providers/digitraffic/client.ts:130,141,228` | **Fixed.** `deadlineMs` (default 10 s); each attempt is capped at the time remaining; a retry is abandoned when less than 250 ms would remain. Unit-tested. |
| P1-2 | During a GraphQL outage, every request retried GraphQL first, adding 300–550 ms each. Found with the new benchmark. | `railway-service.ts:113,128` | **Fixed.** 30 s negative-cache marker (`rail.vehicles:down`). Regression test "GraphQL outage handling". |
| P1-3 | Wrong "previous station" from GraphQL. An ARRIVAL and a DEPARTURE row at the same `scheduledTime` meant `take: 1` could return the arrival. Found by the live parity test. | `graphql.ts:42` | **Fixed:** `take: 2`, then sorted the way REST sorts. |
| P1-4 | Wrong "next station" for freight trains. Non-commercial stops filled the upcoming window and pushed out the next commercial stop (train 5403). Found by the live parity test. | `graphql.ts:43` | **Fixed:** the upcoming rows filter on `commercialStop` true or null. |
| P1-5 | `/api/sources` fetched the REST feeds on its own, so a status check cost a full ingest. | `worker/services/network-service.ts` | **Fixed.** Sources come from the vehicles call's outcomes. Regression test. |
| P1-6 | Train pages fetched the network-wide locations feed to show one train. | `railway-service.ts:152` | **Fixed.** Uses `/train-locations/latest/{number}`, filtered by departure date. Test. |
| P1-7 | The OpenAPI document declares 3.1.0, but schemas used the 3.0 keyword `nullable: true` (93 occurrences). 3.1 validators ignore it, so every `null` the API returns would fail validation. | `worker/discovery/openapi.ts:13` | **Fixed.** Schemas are now JSON Schema 2020-12 (`type: [..., "null"]`). Test `tests/unit/openapi.test.ts`. |
| P1-8 | `cancelledScheduled` on the REST fallback counted cancellations in the `/live-trains` rolling window: 20, versus 390 for the whole day. Its description promises "today". | `railway-service.ts:145` | **Fixed.** Null on the fallback, and shown as "unavailable"/"—". Labels changed from "Cancelled (schedule snapshot)" to "Cancelled today" and from "Running per schedule" to "Running now". Test. |
| P1-9 | REST `/live-trains` lags and omits trains. Late evening, 33 of 81 trains showed newer progress in GraphQL, and `/live-trains` reported 72 running against about 91 positioned. | provider behaviour | **Mitigated** by making GraphQL primary. Documented. |

## 5. Medium- and low-priority findings (P2/P3)

| ID | Pri | Finding | Where | Status |
| --- | --- | --- | --- | --- |
| P2-1 | P2 | The map recomputed the along-track route on every 20 s detail refetch. Measured: route ≈ 9.6 ms median, 14.4 ms max (HKI–JNS, 71 points). | `src/features/map/trains-map-page.tsx:67` | **Fixed.** Memoised on `routeStations` (a stable reference across refetches) and the stop list. |
| P2-2 | P2 | No structured logging or request IDs | `worker/app.ts:144-148`, `worker/observability/log.ts` | **Fixed.** One JSON line per request: requestId (`cf-ray` or a UUID, returned as `X-Request-Id`), method, path, status, representation, duration, cache events and upstream attempts. |
| P2-3 | P2 | The `Link` alternates header dropped the query string | `worker/app.ts:92,119` | **Fixed.** Test. |
| P2-4 | P2 | Markdown 400 errors left out the field details that JSON includes | `worker/render/markdown.ts:260` | **Fixed.** Test. |
| P2-5 | P2 | No CI configuration | `.github/workflows/ci.yml` | **Added. Never executed:** the project is not a git repository. |
| P2-6 | P2 | Coalescing is per request, so concurrent cold misses in one isolate each fetch upstream. Sharing promises across requests is not safe in Workers. | `worker/cache/cache.ts:167` | **Accepted.** Cheap now that the source is about 10 KB gzip. Durable Objects not introduced; no demonstrated need. |
| P2-7 | P2 | GraphQL drops positions it cannot link to a train; REST keeps them as `unknown`. Counts can differ by a few. | `graphql.ts:130` | Documented in README "Known limitations". |
| P2-8 | P2 | The main JS chunk is 628 KB (196 KB gzip) and the MapLibre chunk is 1.1 MB (302 KB gzip) | build output | Accepted. The map chunk is lazy. Not changed: optimising the chunks is out of scope for this audit. |
| P2-9 | P2 | The rail graph (298 KB asset; 13.3 ms to build 25,157 vertices) and the route search run on the main thread | `trains-map-page.tsx:61-62` | Accepted. Loaded only after a train is selected, built once, and kept for the session. A Web Worker would be a Phase 2 change. |
| P2-10 | P2 | "% of active" counts unknown and cancelled trains in the denominator | `src/features/network/network-page.tsx:41` | Intentional, so missing data cannot inflate the figure. Now documented (README, llms.txt). |
| P3-1 | P3 | Markdown escapes table cells (`cell`, `markdown.ts:41`) but not document titles (`markdown.ts:64`). Titles are built by the server from validated values, so there is no injection path. | `worker/render/markdown.ts` | Not changed |
| P3-2 | P3 | The e2e test "shows an error state when the API fails" takes about 7.6 s because of client-side query retries | `e2e/app.spec.ts:133` | Not changed |

**Reviewed with no issue found:**

| Area | Finding | Where |
| --- | --- | --- |
| Inspector | Allowlist of path regexes; rejects `//` (protocol-relative); not a proxy | `src/features/agent/inspector.ts:15-27` |
| Station codes | Validated against `^[A-Za-zÅÄÖåäö0-9_]{1,10}$` | `shared/domain/queries.ts:89` |
| Markdown preview | Renders links only for `/…` and `http(s)://`, and no raw HTML | `src/features/agent/markdown-preview.tsx:20` |
| HTML injection | No `dangerouslySetInnerHTML` anywhere | — |
| Map cleanup | `map.remove()` on unmount | `src/features/map/rail-map.tsx:195` |
| Secrets | None in the source tree; Digitraffic needs no key; `wrangler.jsonc` vars hold only the base URL and `finlive/0.1` | — |
| Dependencies | `pnpm audit`: no known vulnerabilities (2026-12-11) | — |
| Overnight trains | Identity is the train's own departure date; GraphQL takes `departureDate` from the linked train, not from today | — |
| Unknown delay | Missing delay is never on time: adapter returns null on `unknownDelay` | `adapter.ts:57` |

## 6. File paths and line references

The line references are listed in the tables above. The main new or changed files:

| File | What it is |
| --- | --- |
| `worker/providers/digitraffic/graphql.ts` | The query (L30–50); record schemas (L52+); `fromGraphQLVehicles` (L130) |
| `worker/providers/digitraffic/client.ts` | Deadline (L88, L130, L141, L228); `postJson`; observer events |
| `worker/services/railway-service.ts` | `vehicles()` (L101), outage marker (L40, L113, L128), fallback counts (L145), `train()` (L152) |
| `worker/services/network-service.ts` | Metric definitions (header comment) |
| `worker/observability/log.ts` | New |
| `worker/app.ts` | Request-ID and log middleware (L144) |
| `worker/cache/cache.ts` | Events, `mark` and `peek` (L180–185) |
| `worker/discovery/openapi.ts` | L10–16 |
| `worker/discovery/llms.ts` | TTLs, metric definitions, negotiation note |
| `src/features/map/trains-map-page.tsx` | L63–79 |
| `src/features/network/network-page.tsx` | L53–55 |
| `tests/fixtures/graphql-vehicles.mjs`, `tests/helpers.ts`, `scripts/fixture-server.mjs` | GraphQL served from the REST fixtures, sliced the same way |
| `scripts/fetch-snapshots.mjs`, `tests/perf/*.test.ts` | Snapshot and CPU benchmarks; live parity |
| `e2e/benchmark.spec.ts` | Four-way loading-path benchmark |

## 7. Root causes and recommended fixes

- **One payload shape for every question.**
  - Root cause: REST offers only "all trains, full timetables".
  - Fix (done): ask GraphQL for exactly the rows the summary uses, and for one-train views use the one-train endpoints.
  - Rule kept in code: the adapter's `summarizeTrain` is unchanged, so the GraphQL rows go through the same logic. The parity test proves the summaries are identical on live data, except where GraphQL is newer.
- **Retry policy defined per attempt, not per request.**
  - Fix (done): a single deadline budget.
- **The fallback path was not measured.**
  - Fix (done): the benchmark covers both paths, and the outage marker keeps the fallback cheap to enter.
- **A metric's denominator changed with the source.**
  - Fix (done): report the metric as unavailable rather than as a different quantity.
- **Generated contract with the wrong target dialect.**
  - Fix (done): the Zod target now matches the declared OpenAPI version, and a test guards it.
- **Recommended next (not done):**
  - Measure Worker CPU after deploy (`wrangler tail` or the dashboard's CPU-time chart).
  - If the REST fallback is ever used often on Free, cache the fallback snapshot in L2 for longer, or drop the fallback on Free.

## 8. Changes implemented

**Provider and services:**
- GraphQL live-vehicles source with record validation.
- REST fallback with a 30 s outage marker.
- Per-train location endpoint.
- Overall retry deadline.
- POST support.
- Upstream observer events.

**Correctness:**
- Reported rows fixed (take 2).
- Commercial-stop filter.
- Fallback `cancelledScheduled` set to null.
- Metric descriptions in the shared models.

**HTTP:**
- `Link` keeps the query string.
- Markdown error details.
- `X-Request-Id`.
- Structured logs.

**Contracts:**
- OpenAPI uses JSON Schema 2020-12.
- `llms.txt` gained TTLs per source, metric definitions and the statement that negotiation is not AI detection.
- Markdown network summary relabelled.

**Frontend:**
- Route memoisation.
- Network labels "Cancelled today" and "Running now".
- No design-system changes: Tactical Print and the shadcn components are unchanged.

**Tooling:**
- `pnpm snapshots`, `pnpm bench:ingest`, the extended `pnpm bench:human`, and the CI workflow.

**Tests:**
- 89 → 108 unit and integration tests, plus 2 opt-in perf tests.
- New: GraphQL join and fallback, summary equivalence, outage marker, per-train position, deadline, POST and observer, HEAD, Link query, Markdown error details, request ID and log entries, fallback cancelled count, OpenAPI nullability.

**Docs:** README, PHASE_1.md and this file.

## 9. Test and build results (run 2026-12-11, local macOS, Node 22)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `pnpm typecheck` | ✔ clean |
| Lint | `pnpm lint` | ✔ clean |
| Unit and integration | `pnpm test` | ✔ 108 passed, 2 skipped (opt-in perf) |
| E2E (desktop + Pixel 7) | `pnpm test:e2e` | ✔ 17/17 passed |
| Production build | `pnpm build` | ✔ built; chunk-size warning (P2-8) |
| Fixture URL absent from production bundle | `grep -rl 127.0.0.1:4599 dist` | ✔ none |
| Dependency audit | `pnpm audit` | ✔ no known vulnerabilities |
| Live GraphQL/REST parity | `pnpm bench:ingest` | ✔ passed (82 live trains) |
| CI workflow | — | **Unverified** (never run) |
| Deployed Worker | — | **Unverified** (not deployed) |

## 10. Actual benchmark results

### 10a. Loading paths (`pnpm bench:human`, deterministic fixtures, local `vite preview`)

Conditions:
- The fixtures hold 14 position records.
- `vite preview` and the fixture server do not compress, so the bytes are uncompressed.
- Timings are local wall-clock times.
- Token counts are **estimates** (characters ÷ 4), not tokenizer output.

| Path | Browser: req / bytes / ms | Direct Digitraffic: req / bytes | Markdown: bytes / ~tokens | JSON: bytes / ~tokens / records |
| --- | --- | --- | --- | --- |
| `/transport/trains` | 19 / 2,650,854 / 766 | 3 / 542,202 | 3,363 / ~830 | 9,024 / ~2,253 / 12 of 12 |
| `/transport/trains/2026-12-11/9` | 15 / 2,517,714 / 757 | 3 / 155,301 | 2,850 / ~696 | 8,239 / ~2,057 / 1 |
| `/network` | 14 / 867,833 / 689 | 2 / 429,997 | 2,869 / ~706 | 7,268 / ~1,815 / 1 |

- **Parity:** every train in the JSON list also appears in the Markdown (12/12).
- **Browser bytes:** mostly JS (MapLibre) and fonts. API data was 17–51 KB of the total.
- These figures do **not** show that agents finish tasks better. No agent task completion was measured.

### 10b. Server CPU (`pnpm bench:ingest`, saved live snapshots 2026-12-11 ~23:47, local Node 22, **not Workers metrics**)

| Measurement | GraphQL (primary) | REST (fallback) |
| --- | --- | --- |
| Upstream size, decoded | 128–171 KB | 6.9 MB (`/live-trains`) + 17 KB |
| Records | 82 trains | 481 trains, 24,546 rows |
| Parse + validate CPU | 4.7 ms | 26.4 ms |
| Cold `/api/trains?limit=500` CPU | 3.6 ms | 52.9 ms |
| Warm `/api/trains?limit=500` CPU | 0.5 ms | 1.1 ms |
| Warm Markdown `/transport/trains` CPU | 0.4 ms | 0.8 ms |

### 10c. Rail graph (local Node)

| Measurement | Value |
| --- | --- |
| Asset size | 298 KB |
| Vertices | 25,157 |
| Graph build | 13.3 ms |
| HKI–JNS route search (71 points) | 9.6 ms median, 14.4 ms max |

## 11. Free-tier assessment

| Item | Assessment |
| --- | --- |
| CPU per request, GraphQL path | ≈ 3.6 ms cold / ≈ 0.5 ms warm, local. **Likely within Free (10 ms); unverified on Workers.** |
| CPU per request, REST fallback | ≈ 53 ms cold, local. **Exceeds Free.** Used only while GraphQL fails, and at most once per TTL per isolate. On Free those requests may fail with a CPU limit error. |
| Subrequests | At most 4 upstream calls per request on the fallback (GraphQL, locations, schedules, stations). Each call makes at most 3 attempts (`maxRetries = 2`, `client.ts:126`), so at most 12 subrequests. Within the 50-per-request Free limit. |
| Requests per day | An open map tab polls trains every 10 s and the network summary every 15 s, about 600 requests per hour (`src/lib/api.ts:64`, `trains-map-page.tsx:44`). Background tabs do not poll. Free's 100,000 requests per day covers roughly 165 tab-hours per day. Page loads on negotiated routes also run the Worker; hashed assets do not. Estimate; unverified against real traffic. |
| Cache API | No-op on `*.workers.dev`, so a custom domain is needed for the L2 cache. Without it, only the per-isolate L1 cache works. |
| Static assets | Served by Static Assets. With `run_worker_first`, negotiated routes call the Worker; hashed assets bypass negotiation. |

**Verdict:** Free is plausible for normal operation and not guaranteed during a GraphQL outage. Paid removes the risk.

## 12. Remaining deployment blockers

1. **Authorization to deploy.** Not given; nothing was deployed.
2. **Workers plan.** Free with the fallback caveat in section 11, or Paid. This is your decision.
3. **Custom domain**, if the L2 cache is wanted.
4. **Run `pnpm build` immediately before `pnpm deploy`.** `pnpm test:e2e` leaves an e2e build, pointing at the fixture server, in `dist/`. The CI bundle check catches this.

Not blockers, but to do after the first deploy:
- Confirm CPU time in the dashboard.
- Initialise git so CI can run.

## 13. Final release recommendation

**Go**, subject to your authorization and a plan choice:
- No P0 or P1 findings remain open in code.
- All local checks pass.
- The main CPU risk has a measured fix.

After deploying, verify on the live Worker:
- p50 and p99 CPU time for `/api/trains` and `/transport/trains` (Markdown),
- that requests log `upstream` entries only once per TTL,
- that `X-Request-Id` and the log lines appear in Workers Logs.

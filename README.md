# FinLive

FinLive is a real-time explorer for public transport in Finland: the national railway network (Digitraffic) and HSL's buses, trams, metro, commuter trains and ferries in the Helsinki region. Each public URL serves people and AI agents from one address:

| `Accept` | Response |
| --- | --- |
| `text/html` (or absent) | Interactive React app: live map, train and station pages |
| `text/markdown` | Compact Markdown rendered on the server from the same data |
| `application/json` | A typed resource document (`schemaVersion` 2.0) |

```sh
curl -H 'Accept: text/markdown'    https://<host>/transport/trains?trainType=IC&status=delayed
curl -H 'Accept: application/json' https://<host>/transport/trains/2026-12-11/9
curl -H 'Accept: text/markdown'    'https://<host>/transport/trams?route=9'
curl -H 'Accept: text/markdown'    https://<host>/stops/hsl%3A1113131
curl -H 'Accept: image/png' -i     https://<host>/network   # 406 Not Acceptable
```

Agents never get redirected to a separate URL. Every negotiated response sends `Vary: Accept` and a `Link` header that lists the other representations. Markdown is rendered from domain data, never by converting the React HTML.

Content negotiation selects a representation. It does not identify whether the requester is a person or an AI: a browser can ask for Markdown and an agent can ask for HTML.

![Live trains in the dark theme](docs/screenshots/after/dark/desktop/trains-selected.jpg)

More screenshots, light and dark, desktop and mobile: `docs/screenshots/after`.

## Architecture

```
Browser / agent
      │  same URL, Accept header decides
      ▼
Cloudflare Worker (Hono)  ── static assets (Vite build, SPA fallback)
  ├─ http/negotiate      q-values, wildcards, 406, Vary
  ├─ resources/          ResourceDocument builders (one per resource)
  ├─ render/             markdown.ts · json.ts   (independent of React)
  ├─ services/           Railway · Station · Network · Hsl · Transport (unified)
  │                      Stop · Route · reconcile (commuter-train identity)
  ├─ cache/              L1 per-isolate memory → L2 Cache API; TTL + stale-if-error
  ├─ observability/      one structured JSON log line per request
  └─ providers/
        http.ts          shared core: timeout, retry w/ jitter, Retry-After, deadline, observer
        digitraffic/     rail REST + GraphQL, Zod provider schemas, adapter
        hsl/             GTFS-RT protobuf decode (gtfs-realtime-bindings), per-entity
                         validation, adapter; static-index.json (prebuilt from hsl.zip)
        digitransit/     GraphQL client (optional, needs a subscription key)
```

**Multimodal model (Phase 2).**
- `TransitVehicle` is the unified vehicle record (`train | bus | tram | metro | ferry`). Rail-only fields sit under `rail`. Every record lists the provider records it came from in `providers`.
- **Mode** for HSL vehicles comes from the static GTFS route table. The realtime feed has no route type, so an unknown route gives `mode: null`, not a guess.
- **Unknown stays unknown:** a missing speed is `null` (never 0), a missing delay is `null` (never "on time"), and a bearing of 0 from HSL is treated as unset.
- **Commuter trains are reported by both Digitraffic and HSL.** They are merged only when the line and the exact scheduled origin departure match. Distance and unit number can veto a match but never create one. Unsafe candidates stay separate with `identity: "conflict"` or `"ambiguous"`, and the response warns about possible duplicates. Deduplication is therefore conservative, not perfect.
- **Static HSL data** (routes, stops, route shapes) is prebuilt by `pnpm build:hsl-static`:
  - The route and stop index (≈ 685 KB, 157 KB gzipped) is bundled into the Worker.
  - Per-route geometry is served as static assets (`public/data/hsl/routes/*.json`, 456 files, 3.9 MB in total) and loaded one route at a time.
- **Each source has its own cache policy** (for example HSL positions 10 s, trip updates 20 s, alerts 60 s). A failed source degrades its part of the response with a `warnings` entry instead of failing the whole request.

- **`shared/domain`** holds Zod schemas for the domain models, resource envelopes and query parameters. The Worker and the React app both import it.
- **Provider schemas and domain schemas are kept apart.** Provider fields are never forwarded as they come, and invalid upstream records are dropped and counted.
- **Delay status:**
  - Delay is computed from the last timetable row that has an actual time.
  - A train with no actual time has an `unknown` status. It is never counted as `on_time`.
  - A train is `delayed` at 3 minutes or more.
- **Freshness:** every response carries `freshness` (fetchedAt, age, stale, per-source state) plus the `X-Data-Freshness` header. If the provider fails, a stale snapshot is served and marked as stale.
- **Cache:** the per-isolate cache is an optimisation only. It is not durable and not shared across isolates. Concurrent identical upstream calls are merged within a request, not across requests.
- **Frontend stack:**
  - React 19, TanStack Router and Query, Zustand
  - MapLibre GL with the OpenFreeMap Positron basemap
  - Tailwind v4 and shadcn/ui (Base UI) with semantic tokens in `src/global.css`, light and dark; see `DESIGN_SYSTEM.md`
  - Motion, used with `reducedMotion="user"`

## Data sources

| Source | Used for | Licence |
| --- | --- | --- |
| [Fintraffic / Digitraffic rail API](https://www.digitraffic.fi/en/railway-traffic/) | Train locations, live trains, stations, station boards, train detail | CC BY 4.0 |
| [Digitraffic infrastructure API](https://rata.digitraffic.fi/infra-api/) (`radat`) | Railway centrelines for drawing routes along the track; prebuilt into `public/data/rail-network.json` | CC BY 4.0 |
| [HSL GTFS Realtime](https://hsl.fi/en/hsl/open-data) (`realtime.hsl.fi`) | Vehicle positions, trip updates (stop predictions), service alerts | CC BY 4.0, © Helsinki Region Transport |
| [HSL static GTFS](https://hsl.fi/en/hsl/open-data) (`hsl.zip`) | Routes, modes, stops, route shapes; prebuilt, not fetched at runtime | CC BY 4.0, © Helsinki Region Transport |
| [Digitransit routing API](https://digitransit.fi/en/developers/) (optional) | Scheduled vs realtime stop departures with delay and headsign | CC BY 4.0; needs a subscription key |
| [OpenFreeMap](https://openfreemap.org) Positron style | Basemap tiles | © OpenMapTiles, © OpenStreetMap contributors (ODbL) |

Requests send `Digitraffic-User: finlive/0.1` and `Accept-Encoding: gzip`. Digitraffic returns 406 without gzip. The HSL realtime feeds need no key.

**Digitransit key.** Digitransit is the only keyed source, and it is optional:
- In production it is a Worker secret (`wrangler secret put DIGITRANSIT_SUBSCRIPTION_KEY`). Locally it goes in `.dev.vars`; copy `.dev.vars.example`, which holds no credential.
- The key is sent only to the Digitransit URL, as `digitransit-subscription-key`. It never reaches the frontend and is never logged.
- Without a key, `/api/sources` lists Digitransit as `disabled`. Stop departures then come from HSL trip-update predictions: estimated times with `delay: null` and no headsign. The response states which source it used.
- **Live Digitransit has not been verified.** No key was available during development, so the client is tested only against synthetic fixtures.

**How live vehicles are fetched.** The map, train list and network summary come from one GraphQL request (`POST /api/v2/graphql/graphql`):
- It asks for `latestTrainLocations`, each with its linked train.
- Each train comes with only the timetable rows the summary needs: the first and last stop, the last two reported rows, and the next six stopping rows.
- It also asks for `currentlyRunningTrains` and today's cancelled trains.

A live response is about 130–170 KB decoded, about 10 KB on the wire. The full REST `/live-trains` is about 7 MB decoded.

If GraphQL fails, FinLive falls back to REST `/train-locations/latest` + `/live-trains`. It records the failure for 30 s, so later requests skip GraphQL in that window. Responses list the sources they used (`rail.vehicles`, or `rail.locations` + `rail.schedules`).

A train page fetches only that train: `/trains/{date}/{number}` and `/train-locations/latest/{number}`.

**Metric definitions** (`/network`; also in `/llms.txt`). Everything is computed from the current snapshot. Nothing is historical.

| Field | Definition |
| --- | --- |
| `activeVehicles` | Trains with a position in the current snapshot |
| `onTime` / `delayed` / `unknown` / `cancelledActive` | Partition of the active trains by status. `unknown` means no delay information; it is never counted as on time. |
| "% of active" (UI) | `onTime / activeVehicles`. Unknown and cancelled trains stay in the denominator, so missing data lowers the percentage instead of inflating it. |
| `averageDelaySeconds` | Mean of max(0, delay) over active trains with known delay. Null when there are none. |
| `runningScheduled` | Trains Digitraffic reports as running now, with or without a position |
| `cancelledScheduled` | Trains with today's Finnish departure date marked cancelled, all categories. **Null on the REST fallback**, because `/live-trains` is a rolling window, not a day. |
| `staleVehicles` | Active trains whose position is older than 120 s |

## Pages and resources

| Path | HTML | Markdown / JSON |
| --- | --- | --- |
| `/` | Landing | Network overview and entry points |
| `/transport/trains` | Live map with filters | Filtered, paginated train list |
| `/transport/trains/:date/:number` | Train details | Train with timetable |
| `/stations/:code` | Station boards | Departures and arrivals |
| `/network` | Network dashboard: railway metrics plus all-modes counts | Snapshot metrics and source status |
| `/transport` | Unified live map, all modes, with filters | Filtered vehicle list (all providers) |
| `/transport/{buses,trams,metro,ferries}` | The same explorer with the mode fixed | Vehicles of that mode |
| `/transport/vehicles/:id` | Vehicle details | Vehicle, its provider records and identity |
| `/routes`, `/routes/:id` | Route list, route with stops, live vehicles and alerts | Same data |
| `/stops/:id` | Stop with departures and alerts | Same data |
| `/disruptions` | Current service alerts | Same data |
| `/agent` | Agent Inspector (HTML only) | |
| `/docs` | Docs page | Markdown: `llms.txt`; JSON: OpenAPI |

**Train filters:**
- `trainType` (comma-separated), `operator`, `status` (comma-separated: `on_time`, `delayed`, `cancelled`, `unknown`)
- `minSpeed`, `maxSpeed`, `minDelay` (minutes)
- `bbox` (`minLon,minLat,maxLon,maxLat`), `search`
- `limit` (max 500), `offset`

**Vehicle filters** (`/transport`, `/api/vehicles`): `mode`, `provider`, `route`, `operator`, `search`, `minSpeed`, `maxSpeed`, `minDelay` (**seconds**, unlike trains), `status`, `bbox`, `lat`/`lon`/`radius` (metres), `sort` (`delay`, `speed`, `distance`, `observed`), `limit` (max 2000, default 100), `offset`. Unknown speed or delay never matches a speed or delay filter. `/llms.txt` documents the stop, route and disruption filters.

IDs are provider-prefixed (`hsl:1113131`, `hsl:22/1234`, `digitraffic-rail:2026-12-12:9`). Percent-encode them in paths (`hsl%3A22%2F1234`).

Unknown query parameters return 400.

**REST API** under `/api/*`, always JSON:
- `/api/health`, `/api/network`, `/api/sources`
- `/api/trains`, `/api/trains.geojson`, `/api/trains/:date/:number`
- `/api/stations`, `/api/stations/:code`, `/api/stations/:code/departures`
- `/api/vehicles`, `/api/vehicles/:id`, `/api/routes`, `/api/routes/:id`, `/api/stops`, `/api/stops/:id`, `/api/stops/:id/departures`, `/api/disruptions`

**Discovery:** `/llms.txt` and `/openapi.json` (OpenAPI 3.1, with JSON Schema 2020-12 generated from the shared Zod models).

## Local development

Requires Node 22+ and pnpm.

```sh
pnpm install
pnpm dev            # Vite + Worker (workerd) on http://localhost:5173, live Digitraffic data
pnpm build          # typecheck + production build
pnpm preview        # build and serve the production bundle locally
                    # component showcase: pnpm dev, then /design-system (not in production builds)
```

### Environment variables (`wrangler.jsonc` → `vars`)

| Name | Default | Purpose |
| --- | --- | --- |
| `DIGITRAFFIC_BASE_URL` | `https://rata.digitraffic.fi/api/v1` | Upstream base URL |
| `DIGITRAFFIC_USER` | `finlive/0.1` | `Digitraffic-User` header |
| `HSL_REALTIME_BASE_URL` | `https://realtime.hsl.fi` | HSL GTFS-RT feeds |
| `DIGITRANSIT_URL` | `https://api.digitransit.fi/routing/v2/hsl/gtfs/v1` | Digitransit GraphQL endpoint |
| `DIGITRANSIT_SUBSCRIPTION_KEY` | (unset) | **Secret**, not a var: `.dev.vars` locally, `wrangler secret put` in production |

### Track geometry

`public/data/rail-network.json` (about 290 KB, 120 KB gzipped) is generated from Digitraffic's railway centrelines and committed. Rebuild it when the network changes:

```sh
pnpm build:rail-network
```

The script simplifies the lines to 6 m tolerance and snaps line ends onto junctions so the result is one connected graph. The browser then map-matches each train's operating points onto it (`shared/rail-route.ts`).

### HSL static data

`worker/providers/hsl/static-index.json` and `public/data/hsl/routes/` are generated from HSL's static GTFS and committed. Rebuild them when HSL publishes a new feed (the current one is valid 2026-12-11 → 2027-02-08):

```sh
pnpm build:hsl-static              # downloads hsl.zip (~92 MB); or pass a local path
```

`CLOUDFLARE_ENV=e2e` selects the `e2e` environment. That environment points every upstream (Digitraffic, HSL, Digitransit) at the local fixture server on `http://127.0.0.1:4599`.

## Testing

```sh
pnpm typecheck      # tsc -b (app, worker, node configs)
pnpm lint
pnpm test           # Vitest unit + integration on deterministic fixtures (no network)
pnpm test:e2e       # Playwright: builds with CLOUDFLARE_ENV=e2e, serves fixtures, desktop + Pixel 7
pnpm bench:human    # opt-in: browser path vs direct Digitraffic vs Markdown vs JSON (fixtures)
pnpm snapshots      # save live Digitraffic + HSL snapshots into .snapshots/ (git-ignored)
pnpm bench:ingest   # opt-in: CPU of parsing/validation, HSL decode, reconciliation on those snapshots (Node)
pnpm exec playwright install chromium   # first run only
```

- **Fixtures:** `tests/fixtures/digitraffic/` holds a trimmed real snapshot. `tests/fixtures/hsl/` holds trimmed real GTFS-RT protobuf, plus synthetic records listed in its `meta.json` (`pnpm build:hsl-fixtures`). `tests/fixtures/digitransit/` is synthetic JSON.
- **Fixture server:** `scripts/fixture-server.mjs` shifts the snapshot's timestamps so the data looks current. It shifts the HSL protobuf by the same whole-second delta as the Digitraffic JSON, so cross-provider matching still works.
- **No live services in e2e:** the basemap is mocked, so e2e tests never reach Digitraffic or OpenFreeMap.

- **Accessibility:** `e2e/a11y.spec.ts` runs axe (WCAG A and AA rules) on every page in both themes. It finds only part of what WCAG asks.
- **Screenshots:** `node scripts/screenshots.mjs <dir> light,dark`, after an e2e build.

`test:e2e` writes an e2e build into `dist/`, with the fixture URL baked in. Run `pnpm build` again before you deploy.

CI: `.github/workflows/ci.yml` runs check, build, the bundle check and e2e. It has no deploy step. It has not run yet, because the repository has no remote.

**Observability.** Each request writes one JSON log line, which Workers Logs captures. The line holds `requestId` (from `cf-ray`, also returned as `X-Request-Id`), method, path, status, representation, duration, cache events (hit, miss, coalesced, stale, error) and upstream attempts (path, status, ms, error). It uses no external monitoring service.

## Deployment (Cloudflare Workers)

```sh
pnpm deploy         # build + wrangler deploy
```

Nothing is deployed automatically.

Before you deploy:
- **CPU limits:** the Workers Free plan allows 10 ms of CPU per request. The numbers below are local Node measurements on saved live snapshots (`pnpm bench:ingest`), not Workers metrics:

  | Request | CPU (local Node) |
  | --- | --- |
  | Cold `/api/trains?limit=500` on the GraphQL path | ≈ 3.6 ms |
  | Warm request | ≈ 0.5 ms |
  | Cold request on the REST fallback (`/live-trains`) | ≈ 53 ms |

  So Free is plausible while GraphQL is up, and is exceeded while the fallback is in use. Check the real figures in the Workers dashboard after the first deploy.

  HSL work, measured the same way (live snapshots, 2026-12-12, medians of 7): decoding the vehicle feed takes ≈ 1.4 ms, trip summaries ≈ 0.9 ms, and a cold unified `/api/vehicles` (both providers plus reconciliation) took ≈ 30 ms of wall time. That cold path probably exceeds the Free plan's 10 ms CPU. See `PHASE_2_AUDIT.md` §10.
- **Bundle:** the Worker bundle is 2.16 MB, 351 KB gzipped, mostly the bundled HSL static index. The Free plan limit is 3 MB compressed.
- **Secret:** set `DIGITRANSIT_SUBSCRIPTION_KEY` with `wrangler secret put`, if you have a key.
- **Cache API:** it is a no-op on `*.workers.dev`. Use a custom domain for the L2 cache. Otherwise only the per-isolate L1 cache works.

## Benchmarks: how to read them

The Agent Inspector's compare mode and `pnpm bench:human` measure two paths to the same information:
- **The browser path:** the HTML shell, JS, CSS, fonts and API calls. Map tiles are excluded.
- **The agent path:** a single Markdown or JSON request.

Do not compare the HTML shell alone with a full JSON dataset. That comparison is not meaningful, and FinLive does not claim it. Token counts are estimates (about 4 characters per token), not tokenizer output.

Run of `pnpm bench:human` on 2026-12-11 against the 14-record fixtures. These are local numbers, not production numbers. `vite preview` does not compress, so the bytes are uncompressed.

| Path | Browser (requests / bytes) | Direct Digitraffic (requests / bytes) | Markdown | JSON |
| --- | --- | --- | --- | --- |
| `/transport/trains` | 19 / 2.65 MB | 3 / 542 KB | 3.4 KB | 9.0 KB (12 trains) |
| `/transport/trains/{date}/{n}` | 15 / 2.52 MB | 3 / 155 KB | 2.9 KB | 8.2 KB |
| `/network` | 14 / 0.87 MB | 2 / 430 KB | 2.9 KB | 7.3 KB |

Phase 2 run (2026-12-12, same setup, fixtures):

| Path | Browser | Direct provider | Markdown | JSON |
| --- | --- | --- | --- | --- |
| `/transport?mode=tram` | 24 / 2.63 MB | 2 / 38 KB protobuf † | 3.6 KB | 8.2 KB (5 trams) |
| `/stops/hsl%3A1113131` | 18 / 2.58 MB | 1 / 35 KB protobuf † | 3.3 KB | 7.9 KB |
| `/disruptions` | 11 / 0.88 MB | 1 / 17 KB protobuf | 4.7 KB | 5.6 KB (6 alerts) |
| `/network` (now with all modes) | 15 / 0.89 MB | 2 / 430 KB | 3.9 KB | 8.7 KB |

† The protobuf alone cannot answer the question. Mode, stop names and route names need HSL's static GTFS (`hsl.zip`, ≈ 92 MB), which these numbers do not count.

"Direct provider" is the requests a client would make itself to get the same information. With live data the full `/live-trains` alone is about 7 MB decoded.

## Known limitations

- **No history is stored.** FinLive keeps no history, charts, uptime, occupancy or other metrics that Digitraffic doesn't report.
- **Route lines:** they follow the railway centreline (one line per railway, not individual tracks), matched through every operating point the train passes. A leg with no track path falls back to a straight line, and the vehicle panel says so. The network file is built offline and can lag behind infrastructure changes until it is rebuilt.
- **Isolates:** caching happens within one isolate, and request coalescing within one request. No global store is used. Two cold requests that arrive at the same moment both fetch upstream.
- **Positions without a train:** GraphQL drops a position it cannot link to a train. The REST fallback keeps it with `unknown` status. The counts can therefore differ by a few trains between the two paths.
- **Bundle size:** MapLibre is large (the map chunk is about 1 MB minified). It is split into its own lazy route chunk.
- **Agent detection:** clients are never classified by User-Agent. Only the `Accept` header decides the representation.
- **HSL delay:** HSL's trip updates carry predicted times but no delay field, and FinLive has no schedule to compare them with at runtime. HSL vehicles therefore have `delay: null`, and status `unknown`. Scheduled times and delay at a stop need Digitransit.
- **Digitransit is unverified live:** no key was available. See `PHASE_2_AUDIT.md`.
- **Explorer payload:** the full map loads every vehicle (`limit=2000`). With live data that was 892 vehicles, ≈ 823 KB of JSON (≈ 73 KB gzipped) every 10 s while the tab is visible.
- **Disruptions are HSL only.** Railway traffic notices are not included yet.
- **Static HSL data lags** until `pnpm build:hsl-static` is rerun. A new route shows with `mode: null` until then.

## Roadmap

- Phase 3 candidates (out of scope for Phase 2):
  - streaming ingestion (HSL MQTT high-frequency positioning) in a separate service
  - Durable Objects or KV for cross-isolate snapshots
  - historical storage, so punctuality over time can be measured rather than claimed
  - railway traffic notices in `/disruptions`
  - track-level geometry (individual tracks and platforms rather than centrelines)

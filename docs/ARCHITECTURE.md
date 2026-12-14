# FinLive architecture

FinLive is one Cloudflare Worker and one React app. The Worker fetches public transport data, turns it into one set of domain models, and serves each page address as HTML, Markdown or JSON. There is no database, no background process and no other server.

For a plain-language introduction with diagrams, start with [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md).

```
Browser or agent
      │  same URL; the Accept header picks the representation
      ▼
Cloudflare Worker (Hono)                     Static assets
  http/negotiate    Accept → html | markdown | json    (app shell, JS, CSS,
  resources/        one builder per document            route geometry)
  render/           Markdown and JSON from that document
  services/         domain logic over both providers
  cache/            snapshots: isolate memory, then Cache API
  providers/        one adapter per upstream, one shared HTTP core
      │
      ├── Digitraffic rail    GraphQL, with REST as fallback
      ├── HSL GTFS Realtime   three protobuf feeds
      └── Digitransit         GraphQL, optional, needs a key
```

## A request, step by step

Example: `GET /transport?mode=tram` with `Accept: text/markdown`.

1. `worker/app.ts` validates the query with the shared Zod schema. An unknown parameter returns 400.
2. `http/negotiate.ts` picks the representation. If nothing acceptable is available, the answer is 406. For HTML the Worker returns the app shell, and the React app then calls `/api/vehicles`.
3. `resources/transport-documents.ts` asks the services for data and builds a **resource document**: data, filters, summary, freshness, pagination, related links and warnings.
4. `services/transport-service.ts` loads each provider separately, merges the results and applies the filters.
5. Each upstream read goes through `cache/cache.ts`, and on a miss through the provider's adapter.
6. `render/` writes the document as Markdown or JSON. Both come from the same object, so they cannot disagree about the data.
7. One JSON log line is written.

Content negotiation selects a representation. It does not identify whether the requester is a person or an AI, and FinLive never looks at the User-Agent to decide.

## Where things are

| Directory | Responsibility | Must not |
| --- | --- | --- |
| `shared/domain` | Zod schemas for models, documents and queries, used by Worker and app | Contain provider field names |
| `worker/providers` | Fetch, validate and convert one upstream | Know about other providers |
| `worker/services` | Merge, filter, sort, summarize | Parse provider payloads |
| `worker/resources` | Build documents | Render text |
| `worker/render` | Document → Markdown or JSON | Fetch data |
| `src/features` | Pages | Call a provider directly |

## Decisions

### One vehicle model for every mode

`TransitVehicle` covers trains, buses, trams, metro and ferries. Rail-only facts sit under `rail`, and `providers` lists the source records. The Phase 1 train models and URLs are unchanged.

**Missing is never filled in.** Missing speed is `null`, not 0. Missing delay is `null`, not "on time". A route that is not in the static index gives `mode: null`.

### Commuter trains appear in two feeds

Digitraffic and HSL both report Helsinki commuter trains, with no shared identifier. `services/reconcile.ts` links two records only when the **line and the exact scheduled departure from the first station** are equal.

- Distance and unit number can reject a link, but never create one.
- If several records fit, or the positions contradict each other, the records stay separate and are marked `ambiguous` or `conflict`. The list carries a warning.
- The result is careful, not perfect. A train can still appear twice.

### Route and stop names are prebuilt

HSL's realtime feeds contain identifiers only. Names, modes and route shapes come from a 92 MB archive that a Worker cannot load per request. `pnpm build:hsl-static` extracts:
- a route and stop index, which is bundled into the Worker (about 157 KB gzipped),
- one geometry file per route, served as a static asset and loaded when needed.

The price is that the data ages. The current feed is valid until 2027-02-08, and `/api/sources` reports when it has expired.

### Stops of a trip

`services/trip-stops.ts` builds the stop list on a vehicle page. A train's stops come from its Digitraffic timetable, with scheduled times and delay. Other vehicles' stops come from the HSL trip update, which has only predicted or actual times. The response names the source.

### Digitransit is optional

HSL's feeds have no scheduled times, so a delay at a stop needs Digitransit, which requires a key. Without a key, departures come from HSL's predictions and the response says that the delay is unknown. The key is a Worker secret, is sent only to Digitransit, and is never logged or sent to the browser.

### Polling, not streaming

The browser polls every 10 s or slower, and pauses in a hidden tab. A streaming source (HSL publishes one over MQTT) would need a long-lived connection and shared state, which is outside Phase 2.

## Caching and freshness

Normalized snapshots are cached, never rendered responses.

| Source | Fresh for | Served stale, if refreshing fails, for another |
| --- | --- | --- |
| Digitraffic vehicles (GraphQL) | 10 s | 120 s |
| HSL vehicle positions | 10 s | 60 s |
| HSL trip updates | 20 s | 120 s |
| HSL service alerts | 60 s | 600 s |
| Departures of one stop (HSL) | 20 s | 60 s |
| Departures of one stop (Digitransit) | 30 s | 120 s |
| Stops of one trip (HSL) | 20 s | 60 s |
| Station names | 24 h | 7 days |

- **Two layers:** memory inside one isolate, then the Cache API, which is shared within one data centre. The Cache API does nothing on `*.workers.dev`, so production needs a custom domain to benefit from it.
- **Identical fetches are merged within a request only.** The Workers runtime does not let one request wait for another request's I/O. Two cold requests at the same moment both call the provider.
- **Cache keys include the schema version and the upstream URLs,** so a test build and a live build never read each other's data.
- Every document states the age and state of each source it used.

## When something fails

| Failure | Result |
| --- | --- |
| A provider is down, with a recent snapshot | The snapshot is served and marked `stale` |
| A provider is down, without one | The other provider's data is served with a warning that names the missing one |
| Digitraffic GraphQL is down | REST is used, and GraphQL is skipped for 30 s |
| Digitransit fails | Departures come from HSL predictions, with a warning |
| One record is invalid | It is dropped and counted; the rest is served |
| Every needed provider is down | An error response (5xx), never an empty list |

The shared HTTP core (`providers/http.ts`) gives each attempt 5 s and each call 8 s in total. It retries timeouts, network errors, 408, 425, 429 and 5xx with random backoff, and respects `Retry-After`.

An HSL failure is not remembered between requests, so each request during an outage waits for the retries. This took 0.5–0.7 s in the [benchmark](BENCHMARKS.md).

## Security

- Upstream addresses are fixed in configuration. No endpoint accepts a URL to fetch.
- The Agent Inspector sends requests only to an allowlist of FinLive's own paths.
- Provider text is escaped in Markdown, and rendered as text in the app.
- The only secret is the Digitransit key.

## Observability

Each request writes one JSON line for Workers Logs:

| Field | Meaning |
| --- | --- |
| `requestId`, `method`, `path`, `status`, `representation`, `durationMs` | The request. Duration is time spent waiting, not CPU time. |
| `bytes` | Response size before compression |
| `records`, `partial`, `stale` | What the document contained; `null` when the response is not a document |
| `invalidRecords` | Records dropped from the snapshots this request used |
| `cache` | Hits, misses and stale answers, per snapshot |
| `upstream` | Each provider call: path, status, time, error |

Keys, provider payloads and visitor data are not logged. `/api/sources` shows the state of each source. For Digitransit it is the outcome of the last request: `idle` before the first one, and `disabled` without a key.

## The app

- **React 19 with TanStack Router and Query.** Filters live in the URL, so every view can be shared, and the same query string works for Markdown and JSON.
- **MapLibre GL** draws vehicles as canvas layers. Shapes differ by mode, so colour is never the only signal. Stop markers appear from zoom 13. A chosen service alert highlights its routes and stops.
- **Route lines** are HSL's own shapes. For trains that only Digitraffic reports, the line is worked out along the railway network and drawn dashed.
- The visual design is documented in [`DESIGN_SYSTEM.md`](../DESIGN_SYSTEM.md).

## Testing

| Level | What runs |
| --- | --- |
| Unit | Adapters, matching, negotiation and cache, against trimmed real feeds plus deliberately broken records |
| Integration | The whole Worker app with fake upstreams, including outages |
| Browser | The production build in workerd against a local fixture server, on desktop and phone sizes. A second copy runs with HSL failing. |
| Benchmarks | See [`BENCHMARKS.md`](BENCHMARKS.md) |

Tests never call a live service.

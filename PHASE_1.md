# FinLive — Phase 1 checklist (Railway MVP)

> **Historical document.** Phase 1 as it was on 2026-12-11. The design has since been replaced (`DESIGN_SYSTEM.md`), the project is now in Git, and test counts have changed. Current state: `docs/PROJECT_CONTEXT.md`.

Status key: `[x]` done · `[~]` partial / see note · `[ ]` open

## 1. Inspection
- [x] Repo, package.json, tsconfigs, Vite, Wrangler, worker, design tokens, fonts reviewed
- [x] Digitraffic endpoints and response shapes verified against live API + official OpenAPI (`rata.digitraffic.fi/swagger/openapi.json`)
  - Unknown train / station returns `200 []`, not 404 → mapped to our own 404
  - `live-trains` ≈ 10 MB raw JSON, ~680 trains, ~33k timetable rows (daytime). Late evening on 2026-12-11 it was 7 MB, 481–496 trains and ~25k rows.
  - GraphQL (`/api/v2/graphql/graphql`) schema introspected. The reduced live-vehicles query is ≈ 130–170 KB decoded (audit).

## 2. Foundations
- [x] TypeScript `strict` enabled in app, worker and node configs
- [x] `shared/` module (domain contracts) reachable from app + worker via `@shared/*`
- [x] Dependencies: TanStack Router, MapLibre GL, Motion added; unused `react-router` removed
- [x] Design tokens retuned to Tactical Print (paper / ink / signal orange, sharp corners, Geist Pixel + Sans + Mono)

## 3. Domain contracts (`shared/domain`)
- [x] Vehicle, Train, Station, TimetableEvent, NetworkSummary, DataSourceStatus, Pagination, ApiError
- [x] Resource document envelope shared by REST API and agent JSON

## 4. Digitraffic provider (`worker/providers/digitraffic`)
- [x] HTTP client (sends `Accept-Encoding: gzip`; Digitraffic answers 406 without it): base URL, `Digitraffic-User`, timeout, AbortSignal, typed errors, retry w/ backoff + jitter, Retry-After, no retry on 4xx
- [x] Zod provider schemas (separate from domain)
- [x] Per-record tolerant parsing (bad records dropped + counted, not fatal)
- [x] Normalization: identity, coordinates, delay, status, next station
- [x] Overall request deadline across retries (default 10 s) (audit)
- [x] GraphQL live-vehicles source with REST fallback and a 30 s outage marker; verified against live REST data (audit)
- [x] Train pages use per-train endpoints only (audit)

## 5. Caching & services
- [x] Cache abstraction: Cloudflare Cache API store + in-memory store
- [x] Snapshot cache: TTL, stale fallback, per-request coalescing
  - Workers forbid awaiting another request's I/O, so coalescing is per request; stores are shared per isolate
- [x] RailwayService, StationService, NetworkService, SourceService
- [x] Structured request log: request id, representation, cache events, upstream attempts (audit)

## 6. HTTP
- [x] REST API: `/api/network`, `/api/trains`, `/api/trains/:date/:number`, `/api/stations`, `/api/stations/:code`, `/api/stations/:code/departures`, `/api/sources`, `/api/health`
- [x] Query validation, limits, bbox, pagination
- [x] Unknown `/api/*` → JSON 404 (never SPA fallback)
- [x] Content negotiation module (q-values, wildcards, q=0, 406, `Vary: Accept`)
- [x] `run_worker_first` so negotiated routes reach the Worker before Static Assets

## 7. Agent representations
- [x] Markdown renderers (independent of React)
- [x] JSON renderer (deterministic envelope)
- [x] Negotiated: `/`, `/transport/trains`, `/transport/trains/:date/:number`, `/stations/:code`, `/network`

## 8. Frontend
- [x] TanStack Router (code-based, lazy route chunks) + Query, Zustand explorer store
- [x] Landing `/` (live stats, dual-interface explanation, dithered rail illustration)
- [x] Live map `/transport/trains` (MapLibre + OpenFreeMap Positron, filters, keyboard-accessible list, vehicle/station panels, route from timetable, fullscreen, pause/refresh)
- [x] Train details `/transport/trains/:date/:number` (timetable, mini-map, copy JSON, agent link, not-found state)
- [x] Station details `/stations/:code` (departures/arrivals boards)
- [x] Network dashboard `/network` (only metrics derivable from the current snapshot)
- [x] Agent Inspector `/agent` (real same-origin requests, allowlisted paths, compare mode, human-path breakdown)
- [x] Docs `/docs`
- [x] Route lines follow the track: Digitraffic infra `radat` centrelines prebuilt into a static graph (`scripts/build-rail-network.mjs`), map-matched in the browser through every operating point (`Train.routeStations`); straight fallback only for unmatched legs

## 9. Discovery
- [x] `/llms.txt`, `/openapi.json`, `/docs` (negotiated: HTML app page, Markdown = llms.txt, JSON = OpenAPI)

## 10. Tests
- [x] Vitest unit tests (negotiation, client retry/timeout, adapter, queries/filters, cache, renderers)
- [x] Vitest unit + integration tests (Hono app + deterministic fixtures, provider failure modes, parity, discovery, OpenAPI): 108 tests. Plus 2 opt-in perf/parity tests (`pnpm bench:ingest`)
- [x] Playwright e2e against a local fixture upstream (desktop + Pixel 7): 17 tests; basemap tiles mocked offline
- [x] Opt-in benchmark `pnpm bench:human`: browser path vs direct Digitraffic vs Markdown vs JSON. Covers requests, bytes, records, a parity check and estimated tokens.
- [x] Opt-in CPU benchmark `pnpm bench:ingest` on saved live snapshots (local Node, not Workers metrics)

## 11. Docs & release
- [x] README
- [x] Typecheck, lint, unit, e2e, production build (rerun 2026-12-11 during the audit)
- [~] CI workflow added (`.github/workflows/ci.yml`). It has never run: the project is not a git repository yet.
- [x] Final engineering audit: `PHASE_1_AUDIT.md`
- [ ] Deploy: **not done** (needs explicit authorization)

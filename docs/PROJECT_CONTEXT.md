# Project context

What is true about FinLive today. Checked against the source on 2026-12-14. For how it works, see [ARCHITECTURE.md](ARCHITECTURE.md).

| Label | Meaning |
| --- | --- |
| Verified | Present in the source at the path given |
| Proposed | A decision that is written down but not accepted |
| Planned | Agreed work that has not started |
| Limitation | Known behaviour we accept for now |
| Debt | Something to fix |

## Phases

| Phase | State |
| --- | --- |
| 1. Railway | Implemented, not deployed |
| 2. All modes in the HSL area | Implemented, not deployed |
| Industrial design and loading states | Implemented on `feat/industrial-design-system`, not merged to `main` |
| 3 | Not started and not specified. Candidates: [ROADMAP.md](ROADMAP.md) |

## Verified: implemented

| Functionality | Source |
| --- | --- |
| HTML, Markdown and JSON from one URL | `worker/http/negotiate.ts`, `worker/app.ts` |
| REST API for network, trains, stations, vehicles, routes, stops, disruptions, sources and health | `worker/app.ts` |
| `/llms.txt`, `/openapi.json`, negotiated `/docs` | `worker/discovery/` |
| Digitraffic through GraphQL, with REST as fallback | `worker/providers/digitraffic/` |
| HSL vehicle positions, trip updates and alerts | `worker/providers/hsl/` |
| Digitransit departures, optional, needs a key | `worker/providers/digitransit/` |
| Merging commuter trains reported by two providers | `worker/services/reconcile.ts` |
| Snapshot cache with stale-if-error | `worker/cache/cache.ts` |
| One JSON log line per request | `worker/observability/log.ts` |
| Pages: landing, live maps, vehicle, train, station, route, stop, disruptions, network, inspector, docs | `src/router.tsx`, `src/features/` |
| Live updates by polling, 10 s or slower | `src/lib/api.ts` |
| Light and dark themes, loading skeletons | `src/global.css`, `src/components/skeletons.tsx` |
| Component showcase, development and test builds only | `src/features/showcase/` |

**Not implemented:** streaming, WebSockets, Durable Objects, KV, a database, stored history, user accounts, national railway notices.

## Proposed

Decision records with status *Proposed* in [decisions/](decisions/README.md): a smaller map payload, remembering HSL failures, and streaming.

## Limitations

- HSL sends no delay, so HSL vehicles have status `unknown`.
- A commuter train can appear twice when the two records cannot be matched safely.
- `/disruptions` covers HSL only.
- HSL names and shapes are prebuilt. The bundled feed is valid until **2027-02-08** and then needs `pnpm build:hsl-static`.
- The Cache API does nothing on `*.workers.dev`. A custom domain is needed for the shared cache.
- Two cold requests at the same moment both call the provider.

## Debt

- The live map loads every vehicle every 10 s: 823 KB of JSON for 892 vehicles, measured 2026-12-13.
- During an HSL outage each request waits about 0.5–0.7 s, because failures are not remembered.
- Server CPU was measured in local Node only. Figures on Cloudflare are unknown.
- Not tested: screen readers, Safari, Firefox, real phones, polling in a hidden tab.

Figures come from [BENCHMARKS.md](BENCHMARKS.md) and [PHASE_2_AUDIT.md](../PHASE_2_AUDIT.md).

## Historical documents

These record past work. Where they disagree with this file or the source, trust the source: `PHASE_1.md`, `PHASE_1_AUDIT.md`, `PHASE_2.md`, `PHASE_2_AUDIT.md`, `DESIGN_MIGRATION.md`, `docs/PR_DESCRIPTION.md`.

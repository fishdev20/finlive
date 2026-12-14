# 0007. A smaller map payload

- **Status:** Proposed, not implemented
- **Date:** 2026-12-14

## Context

The live map requests every vehicle in full every 10 s. On 2026-12-13 that was 823 KB of JSON (73 KB gzipped) for 892 vehicles. In local Node a cold request took 17.5 ms of CPU, above the 10 ms of the Workers Free plan. The cost on Cloudflare is unknown.

## Proposal

Give the map a smaller response with position, mode, status, heading and id, and load details when a vehicle is selected.

## Open questions

- Do measurements on the deployed Worker show that this is needed?
- A new endpoint, or a field filter on `/api/vehicles`?
- Which fields do search and filters in the list need?
- Is most of the CPU spent on encoding the response, or on parsing and merging?

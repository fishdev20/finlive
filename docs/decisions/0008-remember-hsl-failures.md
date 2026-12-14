# 0008. Remember HSL failures between requests

- **Status:** Proposed, not implemented
- **Date:** 2026-12-14

## Context

When HSL is down, each request repeats the retries and waits about 0.5–0.7 s (local benchmark). Digitraffic GraphQL already has a 30 s outage marker.

## Proposal

Store a short failure marker per HSL feed, for about 30 s, and skip the call while it is set.

## Open questions

- Which failures set the marker? One timeout may be too little evidence.
- How is recovery noticed without sending every request at once?
- The marker must not hide a usable stale snapshot or the partial-data warning.

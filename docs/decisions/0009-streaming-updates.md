# 0009. Streaming updates

- **Status:** Proposed, not implemented
- **Date:** 2026-12-14

## Context

Polling shows positions that can be more than 10 s old. HSL also publishes positions over MQTT. Reading it needs a long-lived connection and shared state, which FinLive does not have ([0005](0005-polling-and-isolate-cache.md)).

## Proposal

Consider a separate streaming component only if 10 s updates prove too slow for users. It would be a new part of the system, not an extension of the current Worker.

## Open questions

- What user need does 10 s polling fail to meet?
- Where would the MQTT connection live, and what would it cost?
- How would browsers receive updates, and how would they fall back to polling?
- Digitraffic trains and HSL vehicles would update at different rates. How is that shown?

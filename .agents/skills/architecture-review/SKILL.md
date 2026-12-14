---
name: architecture-review
description: Review a FinLive design, change or part of the code for architecture problems, without changing any file. Use for new endpoints, providers, shared types, caching or dependencies, and before accepting a decision record.
---

# Architecture review

Review only. Base every claim on the source, not just the documentation.

1. Read `docs/ARCHITECTURE.md`, the related records in `docs/decisions/`, and the design or diff.
2. Check:
   - **Layers:** provider → service → resource document → renderer, with no shortcuts
   - **Contracts:** `shared/domain` has no provider field names, and public changes keep old clients working or are called out
   - **Representations:** HTML, Markdown, JSON, `/openapi.json` and `/llms.txt` are all considered
   - **Data honesty:** unknown stays `null`; stale, partial and source are visible
   - **Runtime:** no waiting on another request's I/O; CPU, payload size and number of upstream calls are reasonable
   - **Caching:** key, lifetime and behaviour when the provider fails
   - **Failure:** what the user sees when each dependency is down
   - **Cost:** is there a simpler option? Is the new dependency or component needed?
3. Check whether the change contradicts an accepted decision. If so, it needs a new record.

## Report

Start with a recommendation: accept, accept with changes, or rethink. Then give the findings by severity, with file references, and the open questions. Separate what the code does now from what is proposed. Say which numbers were measured, where, and which are estimates.

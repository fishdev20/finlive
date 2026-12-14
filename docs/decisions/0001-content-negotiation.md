# 0001. One URL for HTML, Markdown and JSON

- **Status:** Accepted, implemented
- **Date:** 2026-12-11, recorded 2026-12-14

## Context

People and AI agents need the same transport data in different forms. Separate agent URLs can drift from the pages and are harder to share.

## Decision

The `Accept` header picks the representation (`worker/http/negotiate.ts`). Markdown and JSON are rendered from one resource document. The User-Agent is never used to guess who is asking.

## Consequences

- Markdown and JSON cannot disagree about the data.
- Every negotiated response needs `Vary: Accept`, and shared caches must not store it.
- Paths that negotiate must be listed in `run_worker_first` in `wrangler.jsonc`.
- A new page needs a resource document, not only a React page.

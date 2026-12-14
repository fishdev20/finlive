# Loading states: specification and plan

How FinLive shows that content is on its way. Component rules are in [`DESIGN_SYSTEM.md`](../DESIGN_SYSTEM.md); this file holds the reasons, the inventory and the plan.

## What was there before

| Place | Before | Problem |
| --- | --- | --- |
| Skeleton component | None in the project | Nothing to extend: the official shadcn one is added first |
| Vehicle, train, stop, route and station pages | One line of text, "Loading vehicle" | The whole page jumps into place when data arrives |
| Vehicle and train lists on the live maps | One line of text | Empty list, then hundreds of rows |
| Statistics | A spinner in each cell, each a live region without words | Several silent announcements |
| Network page: modes, train types, sources, vehicles | Nothing, or one line | Large shifts further down the page |
| Vehicle details opened from a link | Nothing until the list has loaded | The panel appears without warning |
| Maps | A plain grey area | Looks the same as a broken map |
| A failed background refresh on a detail page | **The loaded page is replaced by an error** | Data that was already there is lost |

Updates come from polling. FinLive has no WebSocket connection, so "reconnection" here means a refresh that succeeds after failed ones. The rules below are about having data or not, so they also hold for a stream.

## When a skeleton is shown

| Situation | Show |
| --- | --- |
| No data yet, request running | Skeleton |
| Data present, refreshing | The data. Never a skeleton. |
| Data present, refresh failed | The data, with "Offline" in the freshness line |
| Data present, filters changed | The previous rows until the new ones arrive |
| No data, request failed | Error with a retry |
| Provider says the item does not exist (404) | "Not reporting now" or "Unknown stop", also after it was shown |
| Map style cannot be loaded | Static hatch with the existing message |
| Agent Inspector, new request | Skeleton. The old response belongs to another request. |

In code the test is *is there data*, not *is a request running*: use `isPending`, never `isFetching`.

## Component

`Skeleton` keeps the shadcn interface (a `div` and its props) and adds `variant`.

| Variant | Look | Motion | For |
| --- | --- | --- | --- |
| `default` | Flat block | Slow fade | Text and values |
| `scan` | Flat block | A thin yellow line passes every 2.4 s | The main item of a view, once |
| `hatch` | Diagonal lines | None | Areas that will hold a picture or a map, and unavailable content |
| `pixel` | Checker of 4 px squares | Two-step flicker, 1.8 s | Large figures, which are set in Geist Pixel |
| `static` | Flat block | None | Repeated rows, so a long list stays calm |

- Colours are two new tokens, `skeleton` and `skeleton-mark`, for each theme. The scan line is `primary`.
- Corners are square and there are no shadows.
- **Yellow.** The design system reserves yellow for brand, action and selection, and bans it as a thin line on white because it has too little contrast to carry meaning. The scan line is an exception, because it carries none: the message is in words. It appears once per view. The "Loading map" label is yellow too: black text on a yellow fill with a black edge, which is readable in both themes.
- **Reduced motion:** every variant is still, and the scan line is not drawn.

## No layout shift

- A placeholder for text sits in a box with the same font classes as the text, one line high (`1lh`). The height is then equal by construction, not by a copied number.
- Compositions use the same Table, Card and Stat components, and the same grid classes, as the content.
- Labels that are known before the data, such as column headings, are shown as text.
- The number of rows cannot be known. Rows are chosen to fill the first screen, and content below a list can still move. On phones this includes whatever is stacked under the list.
- Buttons and notes have placeholders of about the real width and number of lines, so that they wrap like the real ones on phones.
- A notice that only some responses carry cannot be foreseen: "Partial data" and the note that explains a merged train. When one appears, it pushes the content below it down.
- The stop page without Digitransit has an extra hint and a different source note, which can take more lines on a phone. The placeholder matches the page with Digitransit.
- Names that wrap to a second line, such as a long stop name on a phone, do the same.

`e2e/loading.spec.ts` measures positions before and after the data arrives, at 1280 and 390 px, on seven pages. It allows 2 px.

## Announcements

A live region that is inserted together with its text is often not read out. One region is therefore always present in the app frame, and loading parts add their label to it.

- A part announces its label once, and only if it loads for longer than 400 ms.
- Placeholders are hidden from screen readers. The label is also in the page as hidden text, for reading by cursor.
- Errors are announced by the existing alerts.

## Compositions

`src/components/skeletons.tsx`, shown in the showcase:

| Composition | Used by |
| --- | --- |
| `VehicleCardsSkeleton` | Lists on both live maps. The app's vehicle cards are the rows of these lists. |
| `NetworkStatsSkeleton`, `BarListSkeleton`, `RankListSkeleton` | Network page |
| `Stat` with `loading` (existing property) | Network and landing pages |
| `TableSkeleton`, `DepartureTableSkeleton` | Stop and station pages, data sources, vehicle table, timetables |
| `VehicleDetailsSkeleton` | Details drawer on both live maps |
| `RoutePanelSkeleton`, `StopListSkeleton`, `RouteCardsSkeleton` | Route page and route list |
| `InspectorSkeleton` | Agent Inspector, one response or comparison |
| `MapSkeleton` | Both map components |
| `DetailPageSkeleton`, `ExplorerSkeleton` | Whole pages, also while their code is loading |

## Plan

1. Add the shadcn Skeleton; add variants, tokens and animation.
2. Add the announcer and the compositions.
3. Replace the loading states in the table above.
4. Keep loaded data when a refresh fails, on the five detail pages.
5. Extend the showcase and `DESIGN_SYSTEM.md`.
6. Test: variants, tokens in both themes, reduced motion, announcements, equal heights, data kept during refresh and failure, axe on loading pages.

**Not in scope:** the disruptions and docs pages keep `PixelLoader`, and no query, interval or API changes. No package is added.

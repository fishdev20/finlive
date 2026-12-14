# How FinLive works

A plain-language tour of the whole system, as it is on 2026-12-13. For the technical details and the reasons behind them, see [ARCHITECTURE.md](ARCHITECTURE.md).

## In short

FinLive shows where Finnish trains and Helsinki's buses, trams, metro and ferries are right now.

It has two parts:

- **The Worker** is the server. It collects data from the transport providers, combines it and answers questions.
- **The web app** is what people see in the browser: the map, lists and pages.

The same web address works for people and for programs. A person gets a web page. An AI agent can get the same information as short text (Markdown) or as structured data (JSON).

There is **no database**. FinLive shows what is happening now and keeps no history.

> FinLive is built to run on Cloudflare, but it has not been put online yet. So far it runs on a developer's computer, in the same kind of environment Cloudflare uses.

## The whole picture

```
 WHO ASKS
 ┌───────────────────────────┐        ┌───────────────────────────┐
 │ Person                    │        │ AI agent or program       │
 │ uses the web app          │        │ wants text or data        │
 └──────┬─────────────┬──────┘        └─────────────┬─────────────┘
        │             │                             │
        │             │ pages and live data         │ the same addresses
        │             │                             │
        │             ▼                             ▼
        │   FINLIVE (made for Cloudflare)
        │   ┌───────────────────────────────────────────────────────┐
        │   │ WORKER: the server                                    │
        │   │ checks the question, collects, combines, answers      │
        │   │                                                       │
        │   │   ┌─────────────────────┐   ┌─────────────────────┐   │
        │   │   │ Short-term memory   │   │ Ready-made files    │   │
        │   │   │ recent data, kept   │   │ the web app, route  │   │
        │   │   │ for 10 s to 24 h    │   │ lines, rail tracks  │   │
        │   │   └─────────────────────┘   └─────────────────────┘   │
        │   └──────┬───────────────────┬───────────────────┬────────┘
        │          │                   │                   │
        │          ▼                   ▼                   ▼
        │   WHERE THE DATA COMES FROM
        │   ┌──────────────┐   ┌────────────────┐   ┌────────────────┐
        │   │ Digitraffic  │   │ HSL live feeds │   │ Digitransit    │
        │   │ all trains   │   │ Helsinki       │   │ timetable and  │
        │   │ in Finland   │   │ buses, trams,  │   │ delay at one   │
        │   │              │   │ metro, trains, │   │ stop           │
        │   │              │   │ ferries        │   │ (needs a key)  │
        │   └──────────────┘   └────────────────┘   └────────────────┘
        ▼
 ┌───────────────────────────┐
 │ OpenFreeMap               │
 │ the background map        │
 └───────────────────────────┘
```

Two things to notice:

- The browser **never asks the transport providers directly**. It always asks the Worker.
- The one thing the browser gets from elsewhere is the **background map**: land, water, roads and place names.

## The parts

| Part | What it does | Think of it as |
| --- | --- | --- |
| **Web app** | Draws the map, lists and pages. Asks the Worker for new data regularly. | The departure board |
| **Worker** | Receives every question about data, finds the answer and sends it back. | The information desk |
| **Short-term memory** (cache) | Keeps recent data for a short time, so providers are not asked again and again. | A notepad on the desk |
| **Ready-made files** | The app itself, 456 HSL route files and the railway tracks. They are prepared in advance. | A printed timetable |
| **Providers** | The organizations that publish the data. | The sources the desk calls |

### The providers

| Provider | Gives us | Does not give us |
| --- | --- | --- |
| **Digitraffic** | Position, timetable and delay of trains in all of Finland | Anything except trains |
| **HSL live feeds** | Position of Helsinki region vehicles, predicted times at stops, service notices | Delay. It also sends only codes, not names. |
| **Digitransit** | Scheduled and expected times at a stop, so a delay can be shown | It only works with a key. FinLive also works without it. |

## One address, three kinds of answer

Every request says which format it accepts. The Worker looks at that and answers in the right one.

```mermaid
sequenceDiagram
    participant P as Person (browser)
    participant A as AI agent
    participant W as Worker
    Note over P,W: Both ask for the trams page
    P->>W: I accept HTML
    W-->>P: The web app, without data yet
    P->>W: Give me the tram data
    W-->>P: Tram data as JSON
    Note over P: The app draws the map and the list
    loop Every 10 seconds
        P->>W: Give me the tram data
        W-->>P: New positions
    end
    A->>W: I accept Markdown
    W-->>A: The trams as short, readable text
```

- The **person** first gets the app, and the app then asks for the data.
- The **agent** gets the data in one step, without the app.
- The Markdown and JSON answers are written from the same data, so they cannot disagree.
- The Worker does not try to guess whether a visitor is a person or an AI. It only looks at the format that was asked for.

Nearly every page works this way. The exception is the **Agent inspector** (`/agent`), a tool for people that shows what agents receive. It exists only as a web page.

## Inside the Worker

A question passes through a few steps. Each step has one job and its own folder.

```mermaid
flowchart LR
    Q([Question]) --> D[Front desk]
    D --> B[Documents]
    B --> S[Services]
    S --> M[Memory]
    M --> P[Providers]
    B --> R[Rendering]
    R --> O([Answer])
```

| Step | Folder | Its job |
| --- | --- | --- |
| **Front desk** | `worker/app.ts`, `worker/http/` | Checks that the question is valid and which format is wanted |
| **Documents** | `worker/resources/` | Puts one complete answer together: data, its age, its sources and any warnings |
| **Services** | `worker/services/` | Combines the providers, filters, sorts and counts |
| **Memory** | `worker/cache/` | Looks for a recent copy before a provider is asked |
| **Providers** | `worker/providers/` | Fetches from one source and translates it into FinLive's own format |
| **Rendering** | `worker/render/` | Writes the answer as Markdown or JSON |

This separation makes changes safe. If HSL changes its feed, for example, only the HSL folder should need to change.

## Getting the data

The Worker asks a provider only when it has no fresh copy.

```mermaid
flowchart TD
    A[The Worker needs data] --> B{Fresh copy in memory?}
    B -->|Yes| C[Use it]
    B -->|No| D[Ask the provider, and try again if it fails]
    D --> E{Did it answer?}
    E -->|Yes| F[Check every record and drop broken ones]
    F --> G[Save a copy and use it]
    E -->|No| H{Older copy that is still usable?}
    H -->|Yes| I[Use it and mark it as stale]
    H -->|No| J[Say what is missing]
```

How long a copy counts as fresh:

| Data | Fresh for |
| --- | --- |
| Vehicle positions | 10 seconds |
| HSL trip predictions | 20 seconds |
| Departures at a stop | 20 to 30 seconds |
| Service notices | 1 minute |
| Railway station names | 24 hours |

The memory has two levels: one inside the running Worker, and one shared by the Workers in the same Cloudflare data centre. The second level only works when FinLive has its own domain name.

### Keeping the page up to date

The web app asks again on a timer: every 10 seconds for vehicles, and every 15 to 60 seconds for most other live data. This is called **polling**. The provider does not push news to us, so a position on the map can be some seconds old. Each page shows how old its data is.

The app is set to stop asking while its browser tab is hidden.

## Combining the providers

This is the most careful part of FinLive.

**One format for everything.** Each provider describes vehicles in its own way. FinLive translates them all into one format, so the map and the lists do not need to know where a vehicle came from.

**The same train, reported twice.** Helsinki's commuter trains appear in both Digitraffic and HSL, and nothing in the data says that they are the same train. FinLive joins two records only when the line and the exact planned departure time from the first station are the same. If the positions or unit numbers contradict this, they stay separate and the answer carries a warning. So a train may sometimes appear twice, which is better than joining two different trains.

**Names are prepared in advance.** HSL's live feeds contain only codes, such as `31M1`. Names and route lines come from HSL's timetable archive, which is far too large to read for every question (92 MB). A script picks out what is needed and saves it as the ready-made files. They must be rebuilt when HSL publishes a new timetable. The current one is valid until 8 February 2027.

**Missing means missing.** FinLive never fills a gap with a guess. An unknown delay is shown as unknown, not as "on time".

## When something goes wrong

| What happens | What the visitor gets |
| --- | --- |
| A provider is down, but there is a recent copy | The recent copy, marked as stale |
| A provider is down, and there is no copy | The other providers' data, with a note about what is missing |
| Digitraffic's main service fails | Its older service is used instead |
| Digitransit fails or has no key | Departures from HSL's predictions, without delays |
| One record is broken | Only that record is left out |
| Every needed provider is down | A clear error, never an empty list that looks like "no traffic" |

## Safety

- The only secret is the Digitransit key. It stays on the server and is never sent to the browser or written to the logs.
- The Worker only contacts the provider addresses in its settings. Visitors cannot make it open other addresses.
- There are no user accounts. The logs record which address was asked for, including any search words or map position in it, but not who asked.

## Where to find things

| Folder | Contents |
| --- | --- |
| `src/` | The web app |
| `worker/` | The server |
| `shared/` | The common format, used by both |
| `public/data/` | Ready-made route lines and railway tracks |
| `scripts/` | Tools that prepare those files, plus helpers for testing |
| `tests/`, `e2e/` | Automated tests. They use saved example data, never the live providers. |
| `docs/` | Documentation |

## Current limits

- **Not online yet.** How fast it runs on Cloudflare has not been measured.
- **The live map loads every vehicle every 10 seconds.** This is the heaviest request, and probably too heavy for Cloudflare's free plan.
- **HSL publishes no delays** for moving vehicles, so late buses cannot be picked out on the map.
- **Some HSL vehicles have no known type**, because their route is missing from HSL's own timetable archive.
- **Service notices cover HSL only**, not national trains.

The full list is in the [Phase 2 audit](../PHASE_2_AUDIT.md), section 10.

## Words used here

| Word | Meaning |
| --- | --- |
| **Worker** | A small server program that runs on Cloudflare's network |
| **Cache** | A short-term copy of data, kept to save time |
| **JSON** | Structured data that programs read easily |
| **Markdown** | Plain text with simple formatting, easy for people and AI models to read |
| **Polling** | Asking for news on a timer |
| **Stale** | Older than it should be, but still usable |

# FinLive benchmark report

Two questions are measured:

1. What does each way of getting the same information cost: loading the page in a browser, calling the providers directly, asking FinLive for Markdown, or asking FinLive for JSON?
2. Does each way give the right answer?

Server CPU is in a third section, because it decides which Cloudflare plan the app needs.

**In short**
- For seven typical questions, all four ways gave the correct answer on the test data.
- A Markdown answer took 1 request and 3.3–5.6 KB. The same page in a browser took 10–31 requests and 1.0–2.8 MB uncompressed, most of it the app and the map code, which a returning visitor has cached.
- Direct provider access took 17–434 KB and, for most questions, also needs HSL's 92 MB timetable archive.
- With live data the answers are larger, and long lists are split into pages (see [Limits](#limits-of-these-numbers)).

Run on 2026-12-13: Apple M5 Pro, macOS, Node 22, the production Worker code in local workerd. Nothing here was measured on Cloudflare.

## 1. Seven questions, four ways

Command: `pnpm bench:tasks` (source: `e2e/benchmark-tasks.spec.ts`).

| # | Question | FinLive path |
| --- | --- | --- |
| 1 | How many vehicles of each mode are active? | `/network` |
| 2 | Which trains and buses are at least 3 minutes late? | `/transport?mode=train,bus&minDelay=180` |
| 3 | Which vehicles are within 2 km of Helsinki Central station? | `/transport?lat=60.1719&lon=24.9414&radius=2000` |
| 4 | Which lines leave Sörnäinen (M) next, in order? | `/stops/hsl%3A1113131` |
| 5 | Which stops does metro M1 serve towards Vuosaari? | `/routes/hsl%3A31M1` |
| 6 | Which service alerts are active now? | `/disruptions` |
| 7 | Is any data missing, and whose? (HSL's feeds return 503) | `/transport` |

### Size

Requests, then decoded bytes, then gzip bytes in parentheses.

| # | Browser, first visit | Direct provider | Markdown | JSON |
| --- | --- | --- | --- | --- |
| 1 | 15 · 1,020,521 (401,789) | 3 · 433,795 (21,981) † | 1 · 3,850 (1,555) | 1 · 8,719 (1,919) |
| 2 | 31 · 2,827,459 (908,482) | 3 · 433,795 (21,981) | 1 · 3,374 (1,552) | 1 · 6,107 (2,003) |
| 3 | 31 · 2,833,929 (909,891) | 3 · 433,795 (21,981) † | 1 · 4,165 (1,850) | 1 · 10,214 (2,752) |
| 4 | 19 · 2,707,038 (863,955) | 1 · 34,533 (9,808) † | 1 · 3,293 (1,288) | 1 · 7,930 (1,606) |
| 5 | 20 · 2,732,234 (871,263) | not measured ‡ | 1 · 4,614 (1,736) | 1 · 13,890 (4,572) |
| 6 | 10 · 993,573 (395,471) | 1 · 17,324 (5,936) | 1 · 4,736 (2,043) | 1 · 5,585 (2,143) |
| 7 | 30 · 2,831,422 (906,763) | 4 · 430,005 (20,536) | 1 · 5,569 (2,081) | 1 · 16,602 (2,963) |

- † The realtime feed alone does not answer the question. Route names and modes come from HSL's static GTFS (`hsl.zip`, about 92 MB), which is not counted.
- ‡ This answer exists only in that archive, so there is no comparable request.
- Gzip sizes are computed by the benchmark (zlib level 6, per response). The local servers do not compress, so they are not observed network transfer.

### Correctness, latency and tokens

"Correct" means the answer read from that response equals the reference answer. Latency is the median of 5 runs. Tokens are estimates (characters ÷ 4), not tokenizer output.

| # | Records in the answer | Correct: browser / direct / Markdown / JSON | Browser | Direct | Markdown | JSON | Tokens, Markdown | Tokens, JSON |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6 modes | ✔ / reference / ✔ / ✔ | 210 ms | 6.9 ms | 3.3 ms | 3.7 ms | ≈ 949 | ≈ 2,178 |
| 2 | 2 trains | ✔ / reference / ✔ / ✔ | 420 ms | 6.5 ms | 3.1 ms | 3.3 ms | ≈ 835 | ≈ 1,526 |
| 3 | 7 vehicles | ✔ / reference / ✔ / ✔ | 333 ms | 5.9 ms | 2.8 ms | 3.1 ms | ≈ 1,030 | ≈ 2,551 |
| 4 | 12 departures | ✔ / reference / ✔ / ✔ | 331 ms | 4.5 ms | 2.4 ms | 2.8 ms | ≈ 804 | ≈ 1,975 |
| 5 | 27 stops | ✔ / reference / ✔ / ✔ | 584 ms | – | 2.6 ms | 2.8 ms | ≈ 1,143 | ≈ 3,469 |
| 6 | 6 alerts | ✔ / reference / ✔ / ✔ | 180 ms | 1.4 ms | 2.4 ms | 2.5 ms | ≈ 1,165 | ≈ 1,394 |
| 7 | 1 provider | ✔ / reference / ✔ / ✔ | 1,042 ms | 5.2 ms | 464 ms | 684 ms | ≈ 1,369 | ≈ 4,147 |

- Every server is on the same machine, so latency contains no internet delay. It shows processing time only, and FinLive's Worker cache is warm.
- Browser time runs until the answer is visible on the page, and includes starting a fresh browser context.
- Token estimates are not given for the browser (a person reads the page) or for direct access (most feeds are binary protobuf).

**What question 7 shows.** When HSL is down, every request waits for the retries to HSL before FinLive answers with the partial data: about 0.5–0.7 s here, against about 3 ms normally. The answer is correct and names the missing provider, but FinLive does not remember an HSL failure between requests, as it does for Digitraffic's GraphQL endpoint.

### How the reference answer is made

The reference is computed in the benchmark from the provider feeds, with none of FinLive's adapter or matching code. For question 5 it is the route pattern extracted from HSL's static GTFS, which FinLive also serves. That question therefore checks that the stops reach each representation, not that the extraction is right.

Two definitions matter:
- **Active vehicle (question 1).** Rail positions that belong to no train in the timetable feed are left out. The test data has two: a corrupt record and train 999001. FinLive drops such positions and counts them as rejected.
- **Duplicate (questions 1 and 3).** One commuter train is in both providers' feeds on purpose. The reference counts it once, from the fixture's own description.

## 2. Loading paths

Command: `pnpm bench:human` (source: `e2e/benchmark.spec.ts`). One load per page until the network is idle. This run covers the Phase 1 pages too, and records what the browser itself reports as transferred.

| Path | Browser: requests · decoded · transferred | Direct provider: requests · decoded | Markdown | JSON |
| --- | --- | --- | --- | --- |
| `/transport/trains` | 27 · 2,839,014 · 2,323,852 | 3 · 542,202 | 3,420 (≈ 844 tokens) | 9,036 (≈ 2,256), 12 trains |
| `/transport/trains/2026-12-11/9` | 21 · 2,692,911 · 2,175,685 | 3 · 155,301 | 2,900 (≈ 708) | 8,239 (≈ 2,057) |
| `/network` | 15 · 1,020,521 · 1,025,778 | 2 · 429,997 | 3,850 (≈ 949) | 8,719 (≈ 2,178) |
| `/transport?mode=tram` | 31 · 2,828,224 · 2,314,473 | 2 · 38,331 † | 3,621 (≈ 896) | 8,162 (≈ 2,038), 5 trams |
| `/stops/hsl%3A1113131` | 19 · 2,707,038 · 2,189,074 | 1 · 34,533 † | 3,293 (≈ 804) | 7,930 (≈ 1,975) |
| `/disruptions` | 10 · 993,574 · 997,098 | 1 · 17,324 | 4,737 (≈ 1,166) | 5,586 (≈ 1,394), 6 alerts |

- Transferred bytes include headers. On map pages the figure is lower than the decoded size, although the local server does not compress. The cause was not investigated, so use the decoded sizes for those pages.
- Every record in the JSON lists was also found in the Markdown.

Most of a page load is the application, not the data. On `/transport/trains`: 2.48 MB of JavaScript, 167 KB of CSS, 140 KB of fonts and 52 KB of API responses.

## 3. Server CPU

Command: `pnpm bench:ingest`, on live snapshots saved 2026-12-12 at 13:20 UTC: 789 HSL vehicles, 864 HSL trips and 142 trains, giving 892 vehicles after merging. Median of 7.

**This is the CPU time of a local Node process, not Cloudflare's CPU metric.** "Cold" means that FinLive had no cached realtime data.

| Request | Cold | Warm |
| --- | --- | --- |
| `/api/vehicles?limit=2000` (the live map) | 17.5 ms | 7.8 ms |
| `/transport`, Markdown | 11.4 ms | 2.3 ms |
| `/api/stops/hsl:1113131/departures` | 1.3 ms | 0.1 ms |
| `/api/disruptions` | 0.3 ms | 0.2 ms |
| `/api/trains?limit=500`, GraphQL | 4.7 ms | 0.6 ms |
| `/api/trains?limit=500`, REST fallback | 77.6 ms | 0.5 ms |

The Workers Free plan allows 10 ms of CPU per request. A cold live map is above that here, and the REST fallback is far above it.

The vehicle list for the live map was 823,154 bytes of JSON (73,131 gzipped) for 892 vehicles.

## Limits of these numbers

- **The test data is small:** 33 HSL vehicle records and 14 train positions. One request per page against live data on 2026-12-13 at 15:45 gave larger answers:

  | Question | Markdown | JSON | Matches |
  | --- | --- | --- | --- |
  | 2. Late trains and buses | 10,960 bytes | 44,836 bytes | 38 |
  | 3. Within 2 km | 21,772 bytes | 98,852 bytes | 117, of which 100 in the first page |
  | 4. Departures | 3,494 bytes | 11,573 bytes | – |
  | 6. Alerts | 4,567 bytes | 5,391 bytes | 5 |

  For question 3 a client has to follow `nextOffset`, or ask for a higher `limit`, to get the complete answer.
- **Correctness is checked by a program that knows each format.** It shows that the right answer is in the response. It does not show that a language model would read it correctly.
- **The browser figure is a first visit** with an empty cache. Map tiles are excluded.
- **Late buses cannot be found by any path,** because HSL's realtime feed has no delays. Question 2 is correct for trains, and returns no buses.
- **Not measured:** real network transfer and latency, Cloudflare CPU time, and behaviour under load.

## Reproduce

```sh
pnpm bench:tasks     # section 1; also writes test-results/benchmark-tasks.json
pnpm bench:human     # section 2
pnpm snapshots       # saves live provider data for section 3
pnpm bench:ingest    # section 3
pnpm build           # bench:tasks and bench:human leave a test build in dist/
```

Sections 1 and 2 use fixed test data, so sizes and answers repeat, apart from a few bytes where timestamps differ. Times vary between runs and machines.

/**
 * Markdown representations, written for language models: compact tables,
 * explicit units and timestamps, no decoration. Built from the resource
 * documents, never from rendered HTML.
 */
import type {
  Departure,
  DisruptionsDocument,
  RouteDocument,
  RoutesDocument,
  ServiceAlert,
  StopDocument,
  StopRef,
  StopsDocument,
  TransitVehicle,
  VehicleDocument,
  VehiclesDocument,
  BoardEntry,
  Freshness,
  HomeDocument,
  NetworkDocument,
  Pagination,
  RelatedLink,
  ResourceDocument,
  ResourceType,
  SourcesDocument,
  StationDocument,
  StationInfoDocument,
  StationRef,
  StationsDocument,
  TrainDocument,
  TrainsDocument,
  Vehicle,
} from '@shared/domain'

export type AnyDocument =
  | HomeDocument
  | TrainsDocument
  | TrainDocument
  | StationsDocument
  | StationInfoDocument
  | StationDocument
  | NetworkDocument
  | SourcesDocument
  | VehiclesDocument
  | VehicleDocument
  | RoutesDocument
  | RouteDocument
  | StopsDocument
  | StopDocument
  | DisruptionsDocument

const TZ = 'Europe/Helsinki'
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** Local Helsinki HH:MM; every document states the zone once in its header. */
export const time = (iso: string | null | undefined) => (iso ? hm.format(new Date(iso)) : '—')

/**
 * Inline text from a provider (stop names, alert texts): characters that could
 * form links, images, HTML or code spans are backslash-escaped, line breaks
 * collapsed. Provider text is data, never markup.
 */
export const inline = (v: string) => v.replace(/[\\`*[\]<>!|#]/g, (c) => `\\${c}`).replace(/\s*[\r\n]+\s*/g, ' ')

export const cell = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : inline(String(v)))

/** A provider paragraph as a quoted block: escaped, line breaks kept. */
const quote = (v: string) =>
  v
    .split(/\r?\n/)
    .map((l) => `> ${inline(l)}`)
    .join('\n')

export function table(headers: string[], rows: unknown[][]) {
  if (rows.length === 0) return '_No records._'
  const line = (cells: unknown[]) => `| ${cells.map(cell).join(' | ')} |`
  return [line(headers), `|${headers.map(() => '---').join('|')}|`, ...rows.map(line)].join('\n')
}

export function delay(seconds: number | null) {
  if (seconds === null) return 'unknown'
  const m = Math.round(seconds / 60)
  return m === 0 ? 'on time' : m > 0 ? `+${m} min` : `${m} min`
}

const station = (s: StationRef | null) => (s ? `${s.name ?? s.code} (${s.code})` : '—')
const trainLabel = (type: string | null, number: string | number, line?: string | null) =>
  [type, number].filter(Boolean).join(' ') + (line ? ` [${line}]` : '')

function header(doc: ResourceDocument<unknown, unknown, ResourceType>) {
  const f: Freshness = doc.freshness
  const state = f.stale ? `STALE — refresh failed, serving data ${f.ageSeconds}s old` : f.fetchedAt ? `fresh (${f.ageSeconds}s old)` : 'unavailable'
  const failed = f.sources.filter((s) => s.state !== 'ok')
  return [
    `# ${inline(doc.title)}`,
    '',
    doc.description,
    '',
    ...((doc.warnings?.length ?? 0) > 0 ? [...doc.warnings!.map((w) => `> **Warning:** ${inline(w)}`), ''] : []),
    `- Resource: \`${doc.resource}\` · schema ${doc.schemaVersion} · \`${doc.url}\``,
    `- ${doc.source.attribution} (${doc.source.url})`,
    `- Observed: ${f.observedAt ?? 'n/a'}`,
    `- Fetched: ${f.fetchedAt ?? 'n/a'}`,
    `- Freshness: ${state}`,
    ...(failed.length ? [`- Degraded sources: ${failed.map((s) => `${s.id} (${s.state}${s.error ? `: ${s.error}` : ''})`).join('; ')}`] : []),
    `- Times in tables: ${TZ} local (HH:MM). Delays: minutes vs schedule; "unknown" means no delay information, not on time.`,
  ].join('\n')
}

function summaryList(summary: object | null) {
  if (!summary) return '## Summary\n\n_Unavailable._'
  return ['## Summary', '', ...Object.entries(summary).map(([k, v]) => `- ${k}: ${cell(v)}`)].join('\n')
}

function filtersSection(doc: ResourceDocument<unknown, unknown, ResourceType>) {
  if (doc.filters.available.length === 0) return null
  const applied = Object.entries(doc.filters.applied).filter(([, v]) => v !== null)
  return [
    '## Filters',
    '',
    `Applied: ${applied.length ? applied.map(([k, v]) => `\`${k}=${v}\``).join(', ') : 'none'}`,
    '',
    table(
      ['Query parameter', 'Type', 'Description'],
      doc.filters.available.map((f) => [f.name, f.values ? f.values.join(', ') : f.type, f.description]),
    ),
  ].join('\n')
}

function paginationSection(url: string, p: Pagination | null) {
  if (!p) return null
  const from = p.total === 0 ? 0 : p.offset + 1
  const to = Math.min(p.offset + p.limit, p.total)
  let next = ''
  if (p.nextOffset !== null) {
    const [path, qs = ''] = url.split('?')
    const params = new URLSearchParams(qs)
    params.set('offset', String(p.nextOffset))
    next = ` Next page: \`${path}?${params}\``
  }
  return `## Pagination\n\nShowing ${from}–${to} of ${p.total}.${next}`
}

function relatedSection(links: RelatedLink[]) {
  if (!links.length) return null
  return ['## Related', '', ...links.map((l) => `- [${l.title}](${l.href}) — ${l.rel}`)].join('\n')
}

function vehiclesTable(vehicles: Vehicle[]) {
  return table(
    ['Train', 'Operator', 'From → To', 'Next stop', 'km/h', 'Delay', 'Status', 'Lat,Lon', 'Observed', 'Path'],
    vehicles.map((v) => [
      trainLabel(v.trainType, v.vehicleNumber, v.commuterLine),
      v.operator,
      `${v.origin?.code ?? '?'} → ${v.destination?.code ?? '?'}`,
      v.nextStation?.name ?? v.nextStation?.code,
      v.speedKmh,
      delay(v.delaySeconds),
      v.status + (v.stale ? ' (stale position)' : ''),
      `${v.latitude.toFixed(4)},${v.longitude.toFixed(4)}`,
      time(v.observedAt),
      v.departureDate ? `/transport/trains/${v.departureDate}/${v.vehicleNumber}` : null,
    ]),
  )
}

function boardTable(entries: BoardEntry[], kind: 'arrival' | 'departure') {
  return table(
    ['Train', kind === 'arrival' ? 'From' : 'To', 'Scheduled', 'Estimate', 'Delay', 'Track', 'Cancelled', 'Path'],
    entries.map((e) => [
      trainLabel(e.trainType, e.trainNumber, e.commuterLine),
      station(kind === 'arrival' ? e.origin : e.destination),
      time(e.scheduledAt),
      time(e.estimatedAt),
      delay(e.delaySeconds),
      e.track,
      e.cancelled ? 'yes' : 'no',
      `/transport/trains/${e.departureDate}/${e.trainNumber}`,
    ]),
  )
}

function transitSection(t: NetworkDocument['data']['transit']) {
  if (!t) return '## All modes\n\n_Unavailable._'
  return [
    '## All modes',
    '',
    `- Vehicles (a train seen by both providers counts once): ${t.vehicles}`,
    `- Delay known: ${t.delay.known} (on time ${t.delay.onTime}, delayed ${t.delay.delayed}) · unknown: ${t.delay.unknown}`,
    `- Cross-provider identity: ${t.identity.merged} merged, ${t.identity.ambiguous} ambiguous, ${t.identity.conflict} conflict`,
    `- Active disruptions: ${t.activeDisruptions ?? 'unknown'} · stale positions: ${t.staleVehicles}`,
    `- Coverage: ${t.coverage ? `${t.coverage.minLon.toFixed(3)},${t.coverage.minLat.toFixed(3)} – ${t.coverage.maxLon.toFixed(3)},${t.coverage.maxLat.toFixed(3)}` : 'none'}`,
    '',
    table(['Mode', 'Vehicles'], t.byMode.map((m) => [m.mode ?? 'unknown', m.count])),
    '',
    table(['Provider', 'Records', 'Positioned', 'Rejected', 'State'], t.byProvider.map((p) => [p.provider, p.records, p.positioned, p.rejected, p.state])),
  ].join('\n')
}

// ---- Phase 2 tables ---------------------------------------------------------------------

const stopName = (s: StopRef | null) => (s ? (s.name ?? s.code ?? s.id) : null)
const pathOf = (prefix: string, id: string) => `${prefix}/${encodeURIComponent(id)}`
const latlon = (lat: number | null, lon: number | null) => (lat === null || lon === null ? 'no position' : `${lat.toFixed(4)},${lon.toFixed(4)}`)

function transitTable(vehicles: Array<TransitVehicle & { distanceMeters?: number | null }>, withDistance: boolean) {
  return table(
    ['Vehicle', 'Mode', 'Route', 'From → To', 'Next stop', 'km/h', 'Heading°', 'Delay', 'Status', 'Lat,Lon', ...(withDistance ? ['Distance m'] : []), 'Observed', 'Identity', 'Path'],
    vehicles.map((v) => [
      v.label,
      v.mode ?? 'unknown',
      v.routeName,
      v.origin || v.destination ? `${stopName(v.origin) ?? '?'} → ${stopName(v.destination) ?? '?'}` : null,
      stopName(v.nextStop),
      v.speedKmh === null ? null : Math.round(v.speedKmh),
      v.headingDegrees,
      delay(v.delaySeconds),
      v.status + (v.stale ? ' (stale position)' : ''),
      latlon(v.latitude, v.longitude),
      ...(withDistance ? [v.distanceMeters ?? null] : []),
      time(v.observedAt),
      v.identity === 'single' ? v.provider : `${v.identity} (${v.providers.map((p) => p.provider).join('+')})`,
      pathOf('/transport/vehicles', v.id),
    ]),
  )
}

function departuresTable(deps: Departure[]) {
  return table(
    ['Route', 'Mode', 'Headsign', 'Scheduled', 'Estimate', 'Delay', 'Realtime', 'Cancelled', 'Source'],
    deps.map((d) => [d.routeName, d.mode, d.headsign, time(d.scheduledAt), time(d.estimatedAt), delay(d.delaySeconds), d.realtime ? 'yes' : 'no', d.cancelled ? 'yes' : 'no', d.source]),
  )
}

function alertsSection(alerts: ServiceAlert[], heading = '## Service alerts') {
  if (!alerts.length) return `${heading}\n\n_No active alerts._`
  return [
    heading,
    '',
    ...alerts.map((a) =>
      [
        `### ${a.header ? inline(a.header) : '(no header)'}`,
        '',
        `- ID: ${cell(a.id)} · severity ${a.severity} · effect ${cell(a.effect)} · cause ${cell(a.cause)} · active now: ${a.active ? 'yes' : 'no'}`,
        `- Period: ${a.activeFrom ?? 'open'} → ${a.activeUntil ?? 'open'} · language ${cell(a.language)}`,
        `- Modes: ${a.modes.length ? a.modes.join(', ') : 'unknown'} · routes: ${a.routes.length ? a.routes.map(cell).join(', ') : 'none'} · stops: ${a.stops.length ? a.stops.map(cell).join(', ') : 'none'}`,
        ...(a.url ? [`- More: ${cell(a.url)}`] : []),
        ...(a.description ? ['', quote(a.description)] : []),
      ].join('\n'),
    ),
  ].join('\n\n')
}

function body(doc: AnyDocument): string[] {
  switch (doc.resource) {
    case 'home':
      return [
        summaryList(doc.summary),
        '## Representations\n\nSend the same URL with a different `Accept` header.\n\n' +
          table(['Accept', 'Returns'], doc.data.representations.map((r) => [r.mediaType, r.description])),
        '## Resources\n\n' + table(['Path', 'Resource'], doc.data.resources.map((r) => [r.href, r.title])),
      ]
    case 'trains':
      return [summaryList(doc.summary), '## Trains\n\n' + vehiclesTable(doc.data)]
    case 'train': {
      const t = doc.data
      const p = t.position
      return [
        [
          '## Train',
          '',
          `- Identifier: ${t.id}`,
          `- Train: ${trainLabel(t.trainType, t.trainNumber, t.commuterLine)} · category ${cell(t.trainCategory)} · operator ${cell(t.operator)}`,
          `- Route: ${station(t.origin)} → ${station(t.destination)}`,
          `- Status: ${t.status}${t.cancelled ? ' (cancelled)' : ''} · current delay ${delay(t.delaySeconds)} · running now: ${t.runningCurrently ? 'yes' : 'no'}`,
          `- Next stop: ${station(t.nextStation)}`,
          p
            ? `- Position: ${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)} · ${cell(p.speedKmh)} km/h · observed ${p.observedAt}${p.stale ? ' (stale)' : ''}`
            : '- Position: no current position reported',
        ].join('\n'),
        '## Timetable\n\n' +
          table(
            ['Station', 'Event', 'Scheduled', 'Actual', 'Estimate', 'Delay', 'Track', 'Cancelled'],
            t.timetable.map((e) => [
              station(e.station),
              e.type,
              time(e.scheduledAt),
              time(e.actualAt),
              time(e.estimatedAt),
              delay(e.delaySeconds),
              e.track,
              e.cancelled ? 'yes' : 'no',
            ]),
          ),
      ]
    }
    case 'stations':
      return [
        summaryList(doc.summary),
        '## Stations\n\n' +
          table(
            ['Code', 'Name', 'Kind', 'Passenger', 'Lat,Lon', 'Path'],
            doc.data.map((s) => [s.code, s.name, s.kind, s.passengerTraffic ? 'yes' : 'no', `${s.latitude.toFixed(4)},${s.longitude.toFixed(4)}`, `/stations/${s.code}`]),
          ),
      ]
    case 'station': {
      const s = doc.data
      return [
        `## Station\n\n- Code: ${s.code}\n- Name: ${s.name}\n- Kind: ${s.kind}\n- Passenger traffic: ${s.passengerTraffic ? 'yes' : 'no'}\n- Location: ${s.latitude}, ${s.longitude}\n- UIC: ${cell(s.uicCode)}`,
      ]
    }
    case 'station-board': {
      const s = doc.data.station
      return [
        `## Station\n\n- Code: ${s.code}\n- Name: ${s.name}\n- Location: ${s.latitude}, ${s.longitude}\n- Passenger traffic: ${s.passengerTraffic ? 'yes' : 'no'}`,
        summaryList(doc.summary),
        '## Departures\n\n' + boardTable(doc.data.departures, 'departure'),
        '## Arrivals\n\n' + boardTable(doc.data.arrivals, 'arrival'),
      ]
    }
    case 'network': {
      const n = doc.data
      return [
        [
          '## Summary',
          '',
          `- Active trains (with position): ${n.activeVehicles}`,
          `- On time (< ${n.delayThresholdSeconds / 60} min late): ${n.onTime}`,
          `- Delayed (≥ ${n.delayThresholdSeconds / 60} min): ${n.delayed}`,
          `- Unknown delay: ${n.unknown}`,
          `- Cancelled while positioned: ${n.cancelledActive}`,
          `- Average delay of trains with known delay: ${n.averageDelaySeconds === null ? 'n/a' : `${(n.averageDelaySeconds / 60).toFixed(1)} min`}`,
          `- Stale positions (> 2 min old): ${n.staleVehicles}`,
          `- Running now per Digitraffic (with or without position): ${n.runningScheduled ?? 'unavailable'}`,
          `- Cancelled today (Finnish departure date, all categories): ${n.cancelledScheduled ?? 'unavailable'}`,
        ].join('\n'),
        '## By train type\n\n' + table(['Type', 'Trains'], n.byType.map((t) => [t.trainType, t.count])),
        '## Fastest now\n\n' + vehiclesTable(n.fastest),
        '## Most delayed now\n\n' + vehiclesTable(n.mostDelayed),
        transitSection(n.transit),
      ]
    }
    case 'vehicles':
      return [
        [
          '## Summary',
          '',
          `- Matched: ${doc.summary.matched} · returned: ${doc.summary.returned}`,
          `- By mode: ${doc.summary.byMode.map((m) => `${m.mode ?? 'unknown'} ${m.count}`).join(', ') || 'none'}`,
          `- Delay known: ${doc.summary.delayKnown} · unknown: ${doc.summary.delayUnknown}`,
          `- Cross-provider identity: ${doc.summary.identity.merged} merged, ${doc.summary.identity.ambiguous} ambiguous, ${doc.summary.identity.conflict} conflict`,
        ].join('\n'),
        '## Vehicles\n\n' + transitTable(doc.data, doc.filters.applied.lat !== null && doc.filters.applied.lat !== undefined),
      ]
    case 'vehicle': {
      const v = doc.data
      return [
        [
          '## Vehicle',
          '',
          `- ID: ${v.id}${doc.summary.aliasOf ? ` (requested via a merged provider record)` : ''}`,
          `- Mode: ${v.mode ?? 'unknown'} · operator ${cell(v.operator)} · vehicle number ${cell(v.vehicleNumber)}`,
          `- Route: ${cell(v.routeName)}${v.routeId ? ` (${v.routeId})` : ''}`,
          `- Trip: ${v.trip ? `start ${cell(v.trip.startDate)} ${cell(v.trip.startTime)} · direction ${cell(v.trip.directionId)} · ${cell(v.trip.scheduleRelationship)}` : 'unknown'}`,
          `- From → To: ${cell(stopName(v.origin))} → ${cell(stopName(v.destination))}`,
          `- Next stop: ${cell(stopName(v.nextStop))}${v.nextStopStatus ? ` (${v.nextStopStatus})` : ''}`,
          `- Position: ${latlon(v.latitude, v.longitude)} · speed ${v.speedKmh === null ? 'unknown' : `${v.speedKmh} km/h`} · heading ${v.headingDegrees === null ? 'unknown' : `${v.headingDegrees}°`}`,
          `- Delay: ${delay(v.delaySeconds)} · status ${v.status} · occupancy ${v.occupancy ?? 'unknown'}`,
          `- Observed: ${v.observedAt ?? 'unknown'}${v.stale ? ' (stale)' : ''}`,
          `- Identity: ${v.identity}${v.identityNote ? ` — ${inline(v.identityNote)}` : ''}`,
        ].join('\n'),
        ...(v.tripStops
          ? [
              `## Stops of this trip (source: ${v.tripStopsSource})\n\n` +
                table(
                  ['#', 'Stop', 'Code', 'Scheduled', 'Actual/Estimate', 'Delay', 'State', 'Path'],
                  v.tripStops.map((s) => [s.sequence, stopName(s.stop), s.stop.code, time(s.scheduledAt), time(s.estimatedAt), delay(s.delaySeconds), s.cancelled ? 'cancelled' : (s.state ?? 'unknown'), pathOf('/stops', s.stop.id)]),
                ),
            ]
          : []),
        '## Provider records\n\n' + table(['Provider', 'Record id', 'Observed'], v.providers.map((p) => [p.provider, p.id, p.observedAt])),
      ]
    }
    case 'routes':
      return [
        summaryList(doc.summary),
        '## Routes\n\n' + table(['Route', 'Mode', 'Name', 'ID', 'Path'], doc.data.map((r) => [r.shortName, r.mode ?? 'unknown', r.longName, r.id, pathOf('/routes', r.id)])),
      ]
    case 'route': {
      const r = doc.data
      return [
        [
          '## Route',
          '',
          `- ID: ${r.id} · mode ${r.mode ?? 'unknown'} · ${cell(r.shortName)} ${r.longName ? `— ${inline(r.longName)}` : ''}`,
          `- Active vehicles now: ${r.activeVehicles ?? 'unknown (realtime unavailable)'}`,
        ].join('\n'),
        ...r.patterns!.map(
          (p) =>
            `## Pattern ${cell(p.id)} — direction ${cell(p.directionId)} to ${cell(p.headsign)}\n\n` +
            `- Scheduled trips in feed period: ${cell(p.trips)} · geometry: ${p.geometrySource ?? 'none'} (${p.coordinates?.length ?? 0} points)\n\n` +
            table(['#', 'Stop', 'Code', 'Path'], p.stops.map((s, i) => [i + 1, s.name, s.code, pathOf('/stops', s.id)])),
        ),
        alertsSection(r.alerts),
      ]
    }
    case 'stops':
      return [
        summaryList(doc.summary),
        '## Stops\n\n' +
          table(
            ['Name', 'Code', 'Modes', 'Provider', 'Lat,Lon', ...(doc.filters.applied.lat != null ? ['Distance m'] : []), 'Path'],
            doc.data.map((s) => [
              s.name,
              s.code,
              s.modes.join(', ') || 'unknown',
              s.provider,
              latlon(s.latitude, s.longitude),
              ...(doc.filters.applied.lat != null ? [s.distanceMeters] : []),
              pathOf('/stops', s.id),
            ]),
          ),
      ]
    case 'stop': {
      const { stop: s, departures, alerts } = doc.data
      return [
        [
          '## Stop',
          '',
          `- ID: ${s.id} · code ${cell(s.code)} · provider ${s.provider}`,
          `- Modes: ${s.modes.join(', ') || 'unknown'} · platform ${cell(s.platform)}`,
          `- Location: ${s.latitude}, ${s.longitude}`,
          `- Routes: ${s.routes.length ? s.routes.map(cell).join(', ') : 'none listed'}`,
        ].join('\n'),
        ...(departures ? [summaryList(doc.summary), '## Departures\n\n' + departuresTable(departures)] : []),
        ...(s.provider === 'hsl' ? [alertsSection(alerts)] : []),
      ]
    }
    case 'disruptions':
      return [
        [
          '## Summary',
          '',
          `- Matched: ${doc.summary.matched} · returned: ${doc.summary.returned} · active now: ${doc.summary.active}`,
          `- By severity: ${Object.entries(doc.summary.bySeverity).map(([k, v]) => `${k} ${v}`).join(', ')}`,
        ].join('\n'),
        alertsSection(doc.data, '## Alerts'),
      ]
    case 'sources':
      return [
        summaryList(doc.summary),
        '## Sources\n\n' +
          table(
            ['Source', 'Endpoint', 'State', 'Fetched', 'Age s', 'TTL s', 'Records', 'Rejected', 'Error'],
            doc.data.map((s) => [s.name, s.endpoint, s.state, s.fetchedAt, s.ageSeconds, s.ttlSeconds, s.records, s.rejectedRecords, s.error]),
          ),
      ]
  }
}

export function renderMarkdown(doc: AnyDocument): string {
  const d = doc as ResourceDocument<unknown, unknown, ResourceType>
  return (
    [header(d), ...body(doc), filtersSection(d), paginationSection(d.url, d.pagination), relatedSection(d.related)]
      .filter((s): s is string => Boolean(s))
      .join('\n\n') + '\n'
  )
}

export function renderErrorMarkdown(status: number, code: string, message: string, details?: unknown) {
  const issues = Array.isArray(details)
    ? '\n\n' + details.map((d: { path?: string; message?: string }) => `- \`${d.path || '(root)'}\`: ${cell(d.message)}`).join('\n')
    : ''
  return `# Error ${status}: ${code}\n\n${message}${issues}\n\nSee /llms.txt for available resources.\n`
}

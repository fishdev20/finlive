/**
 * Moves a decoded GTFS-RT FeedMessage (plain object, longs as numbers) in time:
 * every POSIX timestamp and each trip's start date/time (GTFS service-day
 * semantics, Europe/Helsinki) by `deltaSeconds`, or trip starts by `tripDeltaSeconds`. Used by the e2e fixture
 * server so HSL fixtures describe "now", like the shifted Digitraffic ones.
 */
const tz = 'Europe/Helsinki'

function offsetMinutes(utcMs) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(utcMs))
      .map((p) => [p.type, p.value]),
  )
  return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - utcMs) / 60000
}

/** GTFS service day start: local noon minus 12 h (correct on DST days). */
function serviceDayStart(yyyymmdd) {
  const y = +yyyymmdd.slice(0, 4), m = +yyyymmdd.slice(4, 6), d = +yyyymmdd.slice(6, 8)
  const guess = Date.UTC(y, m - 1, d, 12)
  return guess - offsetMinutes(guess) * 60000 - 12 * 3600_000
}

const localDate = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)).replace(/-/g, '')

function shiftTrip(t, deltaSeconds) {
  if (!t?.startDate || !t?.startTime) return t
  const [h, mi, s] = t.startTime.split(':').map(Number)
  const ms = serviceDayStart(t.startDate) + ((h * 60 + mi) * 60 + s) * 1000 + deltaSeconds * 1000
  const date = localDate(ms)
  const secs = Math.round((ms - serviceDayStart(date)) / 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return { ...t, startDate: date, startTime: `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}` }
}

export function shiftFeed(feed, deltaSeconds, tripDeltaSeconds = deltaSeconds) {
  const sh = (s) => (typeof s === 'number' ? s + deltaSeconds : s)
  const stu = (x) => (x ? { ...x, ...(x.time !== undefined ? { time: sh(x.time) } : {}) } : x)
  return {
    header: { ...feed.header, timestamp: sh(feed.header.timestamp) },
    entity: feed.entity.map((e) => ({
      ...e,
      ...(e.vehicle ? { vehicle: { ...e.vehicle, timestamp: sh(e.vehicle.timestamp), trip: shiftTrip(e.vehicle.trip, tripDeltaSeconds) } } : {}),
      ...(e.tripUpdate
        ? {
            tripUpdate: {
              ...e.tripUpdate,
              timestamp: sh(e.tripUpdate.timestamp),
              trip: shiftTrip(e.tripUpdate.trip, tripDeltaSeconds),
              stopTimeUpdate: (e.tripUpdate.stopTimeUpdate ?? []).map((s) => ({
                ...s,
                ...(s.arrival ? { arrival: stu(s.arrival) } : {}),
                ...(s.departure ? { departure: stu(s.departure) } : {}),
              })),
            },
          }
        : {}),
      ...(e.alert ? { alert: { ...e.alert, activePeriod: (e.alert.activePeriod ?? []).map((p) => ({ ...(p.start ? { start: sh(p.start) } : {}), ...(p.end ? { end: sh(p.end) } : {}) })) } } : {}),
    })),
  }
}

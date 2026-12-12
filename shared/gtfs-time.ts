/**
 * GTFS service-day time arithmetic (Europe/Helsinki).
 *
 * GTFS times count from "noon minus 12 h" of the service day in local time,
 * not from midnight: on DST change days that differs from midnight by an hour,
 * and trips after midnight have times past 24:00:00 (e.g. 25:03:00) on the
 * previous service day. Runtime-independent (Intl only).
 */
const TZ = 'Europe/Helsinki'

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** Offset of Helsinki local time from UTC at the given instant, in minutes. */
export function helsinkiOffsetMinutes(utcMs: number): number {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]))
  return (Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - Math.floor(utcMs / 1000) * 1000) / 60000
}

/** `20261212` or `2026-12-12` → epoch ms of the service day's "noon minus 12 h". Null when malformed. */
export function serviceDayStart(date: string): number | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(date)
  if (!m) return null
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 12)
  const noon = guess - helsinkiOffsetMinutes(guess) * 60_000
  return noon - 12 * 3_600_000
}

/** Seconds since service-day start for `HH:MM:SS` (hours may exceed 23). Null when malformed. */
export function gtfsTimeSeconds(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(time)
  if (!m) return null
  const [h, mi, s] = [+m[1]!, +m[2]!, +m[3]!]
  if (mi > 59 || s > 59 || h > 47) return null
  return h * 3600 + mi * 60 + s
}

/** Absolute instant (epoch ms) of a GTFS service date + time. */
export function gtfsInstant(date: string, time: string): number | null {
  const day = serviceDayStart(date)
  const secs = gtfsTimeSeconds(time)
  return day === null || secs === null ? null : day + secs * 1000
}

/** `20261212` → `2026-12-12` (null when malformed). */
export function isoServiceDate(date: string): string | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(date)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

/** Epoch seconds or ms → ISO 8601. */
export const isoFromSeconds = (s: number) => new Date(s * 1000).toISOString()

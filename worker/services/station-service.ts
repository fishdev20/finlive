import { inBBox, type Station, type StationBoard, type StationsQuery } from '@shared/domain'
import type { Snapshot, SnapshotCache } from '../cache/cache'
import { toBoardEntries, toStation, type StationNames } from '../providers/digitraffic/adapter'
import type { DigitrafficRail } from '../providers/digitraffic/rail'
import { SOURCES, errorMessage, type SourceOutcome } from './sources'

export interface StationsSnapshot {
  items: Station[]
  rejected: number
}

export interface BoardSnapshot {
  arrivals: StationBoard['arrivals']
  departures: StationBoard['departures']
  rejected: number
}

const fold = (s: string) => s.toLocaleLowerCase('fi').normalize('NFD').replace(/\p{Diacritic}/gu, '')

export class StationService {
  private readonly rail: DigitrafficRail
  private readonly cache: SnapshotCache
  private namesFor: { fetchedAt: string; names: StationNames } | null = null

  constructor(rail: DigitrafficRail, cache: SnapshotCache) {
    this.rail = rail
    this.cache = cache
  }

  snapshot(): Promise<Snapshot<StationsSnapshot>> {
    return this.cache.get(SOURCES.stations.id, SOURCES.stations.policy, async () => {
      const { items, rejected } = await this.rail.stations()
      return { items: items.map(toStation), rejected }
    })
  }

  async outcome(): Promise<SourceOutcome<StationsSnapshot>> {
    try {
      return { id: SOURCES.stations.id, snapshot: await this.snapshot() }
    } catch (e) {
      return { id: SOURCES.stations.id, snapshot: null, error: errorMessage(e) }
    }
  }

  /**
   * Station code → name. Degrades to "no names" when metadata is unavailable,
   * so train data can still be served with codes only.
   */
  async names(): Promise<{ names: StationNames; outcome: SourceOutcome<StationsSnapshot> }> {
    const outcome = await this.outcome()
    if (!outcome.snapshot) return { names: () => null, outcome }
    const snap = outcome.snapshot
    if (this.namesFor?.fetchedAt !== snap.fetchedAt) {
      const map = new Map(snap.value.items.map((s) => [s.code, s.name]))
      this.namesFor = { fetchedAt: snap.fetchedAt, names: (code) => map.get(code) ?? null }
    }
    return { names: this.namesFor.names, outcome }
  }

  async search(query: StationsQuery) {
    const snapshot = await this.snapshot()
    const needle = query.search ? fold(query.search) : null
    const matched = snapshot.value.items
      .filter((s) => query.passenger === undefined || s.passengerTraffic === query.passenger)
      .filter((s) => !query.bbox || inBBox(s.longitude, s.latitude, query.bbox))
      .filter((s) => !needle || fold(s.name).includes(needle) || fold(s.code) === needle)
      .sort((a, b) => {
        // Exact code match first, then passenger stations, then name.
        if (needle) {
          const ea = fold(a.code) === needle ? 0 : 1
          const eb = fold(b.code) === needle ? 0 : 1
          if (ea !== eb) return ea - eb
        }
        return Number(b.passengerTraffic) - Number(a.passengerTraffic) || a.name.localeCompare(b.name, 'fi')
      })
    return { items: matched.slice(query.offset, query.offset + query.limit), total: matched.length, snapshot }
  }

  async get(code: string) {
    const snapshot = await this.snapshot()
    return { station: snapshot.value.items.find((s) => s.code === code) ?? null, snapshot }
  }

  async board(code: string, limit: number) {
    const { names } = await this.names()
    const snapshot = await this.cache.get(`${SOURCES.stationBoard.id}:${code}:${limit}`, SOURCES.stationBoard.policy, async () => {
      const { items, rejected } = await this.rail.stationTrains(code, limit)
      const { arrivals, departures } = toBoardEntries(items, code, names)
      return { arrivals: arrivals.slice(0, limit), departures: departures.slice(0, limit), rejected } satisfies BoardSnapshot
    })
    return snapshot
  }
}

/**
 * Builds the Digitraffic GraphQL vehicles response (worker/providers/digitraffic/graphql.ts)
 * from the REST fixtures, applying the same slicing the real query asks the server for.
 * Shared by the Vitest helpers and the Playwright fixture server.
 */
const row = (r) => ({
  type: r.type,
  scheduledTime: r.scheduledTime,
  actualTime: r.actualTime ?? null,
  unknownDelay: r.unknownDelay ?? null,
  trainStopping: r.trainStopping ?? null,
  commercialStop: r.commercialStop ?? null,
  cancelled: r.cancelled ?? null,
  station: { shortCode: r.stationShortCode },
})
const asc = (a, b) => Date.parse(a.scheduledTime) - Date.parse(b.scheduledTime)

export function graphqlVehicles(locations, trains, today) {
  const byId = new Map(trains.map((t) => [`${t.departureDate}:${t.trainNumber}`, t]))
  const train = (t) => {
    if (!t) return null
    const rows = [...t.timeTableRows].sort(asc)
    return {
      trainNumber: t.trainNumber,
      departureDate: t.departureDate,
      runningCurrently: t.runningCurrently ?? null,
      cancelled: t.cancelled ?? null,
      deleted: t.deleted ?? null,
      commuterLineid: t.commuterLineID ?? '',
      trainType: t.trainType ? { name: t.trainType, trainCategory: t.trainCategory ? { name: t.trainCategory } : null } : null,
      operator: t.operatorShortCode ? { shortCode: t.operatorShortCode } : null,
      first: rows.slice(0, 1).map(row),
      last: rows.slice(-1).map(row),
      reported: rows.filter((r) => r.actualTime).slice(-2).reverse().map(row),
      upcoming: rows.filter((r) => r.trainStopping && !r.actualTime && r.commercialStop !== false).slice(0, 6).map(row),
    }
  }
  return {
    data: {
      latestTrainLocations: locations.map((l) => ({
        timestamp: l.timestamp,
        speed: l.speed ?? null,
        accuracy: l.accuracy ?? null,
        location: l.location?.coordinates ?? null,
        train: train(byId.get(`${l.departureDate}:${l.trainNumber}`)),
      })),
      running: trains.filter((t) => t.runningCurrently).map((t) => ({ trainNumber: t.trainNumber })),
      cancelledToday: trains.filter((t) => t.cancelled && t.departureDate === today).map((t) => ({ trainNumber: t.trainNumber })),
    },
  }
}

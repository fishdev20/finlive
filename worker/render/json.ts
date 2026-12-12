import type { AnyDocument } from './markdown'

/**
 * JSON representation: the resource document itself. Deterministic because
 * builders create objects with a fixed key order and use null, never undefined.
 */
export const renderJson = (doc: AnyDocument | object) => JSON.stringify(doc)

/** Number of primary records in a document, exposed as X-Resource-Records. */
export function recordCount(doc: AnyDocument): number {
  switch (doc.resource) {
    case 'trains':
    case 'stations':
    case 'sources':
      return doc.data.length
    case 'station-board':
      return doc.data.arrivals.length + doc.data.departures.length
    case 'train':
      return doc.data.timetable.length
    case 'network':
      return doc.data.activeVehicles
    case 'station':
      return 1
    case 'home':
      return doc.data.resources.length
    case 'vehicles':
    case 'routes':
    case 'stops':
    case 'disruptions':
      return doc.data.length
    case 'vehicle':
    case 'route':
      return 1
    case 'stop':
      return doc.data.departures?.length ?? 1
  }
}

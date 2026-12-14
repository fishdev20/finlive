/**
 * OpenAPI 3.1 description of the public API and negotiated pages.
 * Response schemas are generated from the shared Zod domain models so they
 * cannot drift from the implementation.
 */
import { z } from 'zod'
import {
  ApiError,
  DataSourceStatus,
  Departure,
  NetworkSummary,
  Route,
  SCHEMA_VERSION,
  ServiceAlert,
  Station,
  StationBoard,
  Stop,
  TransitNetworkSummary,
  TransitVehicle,
  VehicleDetail,
  Train,
  Vehicle,
} from '@shared/domain'
import { STATION_FILTERS, TRAIN_FILTERS } from '../resources/documents'
import { DISRUPTION_FILTERS, ROUTE_FILTERS, STOP_FILTERS, VEHICLE_FILTERS } from '../resources/transport-documents'

// OpenAPI 3.1 schemas are JSON Schema 2020-12: nullability is `type: [..., 'null']` / `anyOf`, not the
// 3.0-only `nullable: true` keyword (which 3.1 validators ignore, rejecting every null the API returns).
const schema = (s: z.ZodType) => {
  const { $schema: _drop, ...rest } = z.toJSONSchema(s, { target: 'draft-2020-12', unrepresentable: 'any' })
  void _drop
  return rest
}

const filterParams = (filters: typeof TRAIN_FILTERS) =>
  filters.map((f) => ({
    name: f.name,
    in: 'query',
    required: false,
    description: f.description,
    schema: f.type === 'number' ? { type: 'number' } : f.values ? { type: 'string', enum: f.values } : { type: 'string' },
  }))

const envelope = (resource: string, data: object, summary: object = { type: 'object' }) => ({
  type: 'object',
  required: ['resource', 'schemaVersion', 'url', 'title', 'source', 'freshness', 'filters', 'summary', 'data', 'pagination', 'related'],
  properties: {
    resource: { type: 'string', enum: [resource] },
    schemaVersion: { type: 'string', enum: [SCHEMA_VERSION] },
    url: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    source: { $ref: '#/components/schemas/SourceInfo' },
    freshness: { $ref: '#/components/schemas/Freshness' },
    filters: { type: 'object' },
    summary,
    data,
    pagination: { oneOf: [{ $ref: '#/components/schemas/Pagination' }, { type: 'null' }] },
    related: { type: 'array', items: { $ref: '#/components/schemas/RelatedLink' } },
    warnings: { type: 'array', items: { type: 'string' }, description: 'Partial-data warnings (a provider failed, a snapshot is stale, records could not be reconciled). Empty or absent when complete.' },
  },
})

const ok = (description: string, body: object, extraTypes: string[] = []) => ({
  description,
  headers: {
    Vary: { schema: { type: 'string' }, description: 'Always includes Accept on negotiated routes' },
    'X-Data-Freshness': { schema: { type: 'string', enum: ['fresh', 'stale'] } },
  },
  content: {
    'application/json': { schema: body },
    ...Object.fromEntries(extraTypes.map((t) => [t, { schema: { type: 'string' } }])),
  },
})

const errors = {
  '400': { description: 'Invalid parameters', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
  '404': { description: 'Not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
  '502': { description: 'Upstream unavailable and no cached snapshot', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
  '504': { description: 'Upstream timed out and no cached snapshot', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
}

const negotiated = ['text/markdown', 'text/html']
const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` })
const dateParam = { name: 'date', in: 'path', required: true, schema: { type: 'string', format: 'date' }, description: 'Departure date (Finnish local), YYYY-MM-DD' }
const numberParam = { name: 'number', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }
const codeParam = { name: 'code', in: 'path', required: true, schema: { type: 'string' }, description: 'Station short code, e.g. HKI' }
const idParam = (what: string, example: string) => ({
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string' },
  description: `${what} id, URL-encoded (colon and slash as %3A and %2F), e.g. ${encodeURIComponent(example)}`,
})
const limitParam = { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } }
const withDistance = (n: string) => ({ allOf: [ref(n), { type: 'object', properties: { distanceMeters: { type: ['integer', 'null'], description: 'Metres from lat/lon when given' } } }] })
const routeDetail = {
  allOf: [
    ref('Route'),
    { type: 'object', properties: { activeVehicles: { type: ['integer', 'null'] }, alerts: { type: 'array', items: ref('ServiceAlert') } } },
  ],
}
const stopDetail = {
  type: 'object',
  properties: { stop: ref('Stop'), departures: { oneOf: [{ type: 'array', items: ref('Departure') }, { type: 'null' }] }, alerts: { type: 'array', items: ref('ServiceAlert') } },
}
const vehiclesOp = (summary: string, extra: string[] = []) => ({
  get: {
    summary,
    parameters: filterParams(VEHICLE_FILTERS),
    responses: { '200': ok('Vehicles document', ref('VehiclesDocument'), extra), '406': { description: 'No acceptable representation' }, ...errors },
  },
})

export function openApiDocument(origin: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'FinLive API',
      version: '0.2.0',
      description:
        'Real-time Finnish transport: national railway (Digitraffic) and Helsinki region bus, tram, metro, ferry and commuter train (HSL). Page URLs are content-negotiated: text/html (app), text/markdown, application/json; negotiation selects a representation and does not identify whether the client is a person or an AI. /api/* is JSON only. Unknown values are null: missing speed is not 0 and missing delay is not on time. Data: Fintraffic / digitraffic.fi and HSL, CC BY 4.0.',
    },
    servers: [{ url: origin }],
    paths: {
      '/transport/trains': {
        get: { summary: 'Live trains (negotiated)', parameters: filterParams(TRAIN_FILTERS), responses: { '200': ok('Trains document', ref('TrainsDocument'), negotiated), '406': { description: 'No acceptable representation' }, ...errors } },
      },
      '/transport/trains/{date}/{number}': {
        get: { summary: 'One train with timetable (negotiated)', parameters: [dateParam, numberParam], responses: { '200': ok('Train document', ref('TrainDocument'), negotiated), ...errors } },
      },
      '/stations/{code}': {
        get: { summary: 'Station arrivals and departures (negotiated)', parameters: [codeParam], responses: { '200': ok('Station board document', ref('StationBoardDocument'), negotiated), ...errors } },
      },
      '/network': { get: { summary: 'Network summary (negotiated)', responses: { '200': ok('Network document', ref('NetworkDocument'), negotiated), ...errors } } },
      '/api/trains': { get: { summary: 'Live trains', parameters: filterParams(TRAIN_FILTERS), responses: { '200': ok('Trains document', ref('TrainsDocument')), ...errors } } },
      '/api/trains.geojson': {
        get: {
          summary: 'Live trains as GeoJSON FeatureCollection ([lon, lat])',
          parameters: filterParams(TRAIN_FILTERS),
          responses: { '200': { description: 'FeatureCollection', content: { 'application/geo+json': { schema: { type: 'object' } } } }, ...errors },
        },
      },
      '/api/trains/{date}/{number}': { get: { summary: 'One train', parameters: [dateParam, numberParam], responses: { '200': ok('Train document', ref('TrainDocument')), ...errors } } },
      '/api/stations': { get: { summary: 'Stations', parameters: filterParams(STATION_FILTERS), responses: { '200': ok('Stations document', envelope('stations', { type: 'array', items: ref('Station') })), ...errors } } },
      '/api/stations/{code}': { get: { summary: 'Station metadata', parameters: [codeParam], responses: { '200': ok('Station document', envelope('station', ref('Station'))), ...errors } } },
      '/api/stations/{code}/departures': {
        get: {
          summary: 'Station arrivals and departures',
          parameters: [codeParam, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } }],
          responses: { '200': ok('Station board document', ref('StationBoardDocument')), ...errors },
        },
      },
      '/api/network': { get: { summary: 'Network summary', responses: { '200': ok('Network document', ref('NetworkDocument')), ...errors } } },
      '/api/sources': { get: { summary: 'Observed upstream source status', responses: { '200': ok('Sources document', envelope('sources', { type: 'array', items: ref('DataSourceStatus') })) } } },
      // ---- Phase 2: unified transport ----
      '/transport': vehiclesOp('Live vehicles, all modes (negotiated)', negotiated),
      '/transport/buses': vehiclesOp('Live HSL buses (negotiated; mode fixed, ?mode= other than bus is 400)', negotiated),
      '/transport/trams': vehiclesOp('Live HSL trams (negotiated)', negotiated),
      '/transport/metro': vehiclesOp('Live HSL metro (negotiated)', negotiated),
      '/transport/ferries': vehiclesOp('Live HSL ferries (negotiated)', negotiated),
      '/transport/vehicles/{id}': {
        get: { summary: 'One vehicle (negotiated). A provider record id merged into another vehicle resolves to it.', parameters: [idParam('Vehicle', 'hsl:22/1534')], responses: { '200': ok('Vehicle document', ref('VehicleDocument'), negotiated), ...errors } },
      },
      '/routes': { get: { summary: 'HSL routes (negotiated)', parameters: filterParams(ROUTE_FILTERS), responses: { '200': ok('Routes document', ref('RoutesDocument'), negotiated), ...errors } } },
      '/routes/{id}': { get: { summary: 'Route with patterns, shapes, live count and alerts (negotiated)', parameters: [idParam('Route', 'hsl:31M1')], responses: { '200': ok('Route document', ref('RouteDocument'), negotiated), ...errors } } },
      '/stops/{id}': { get: { summary: 'Stop with departures (negotiated)', parameters: [idParam('Stop', 'hsl:1113131'), limitParam], responses: { '200': ok('Stop document', ref('StopDocument'), negotiated), ...errors } } },
      '/disruptions': { get: { summary: 'HSL service alerts (negotiated)', parameters: filterParams(DISRUPTION_FILTERS), responses: { '200': ok('Disruptions document', ref('DisruptionsDocument'), negotiated), ...errors } } },
      '/api/vehicles': vehiclesOp('Live vehicles, all modes'),
      '/api/vehicles/{id}': { get: { summary: 'One vehicle', parameters: [idParam('Vehicle', 'digitraffic-rail:2026-12-11:1632')], responses: { '200': ok('Vehicle document', ref('VehicleDocument')), ...errors } } },
      '/api/routes': { get: { summary: 'HSL routes', parameters: filterParams(ROUTE_FILTERS), responses: { '200': ok('Routes document', ref('RoutesDocument')), ...errors } } },
      '/api/routes/{id}': { get: { summary: 'One route', parameters: [idParam('Route', 'hsl:31M1')], responses: { '200': ok('Route document', ref('RouteDocument')), ...errors } } },
      '/api/stops': { get: { summary: 'Stops and railway stations, with radius search', parameters: filterParams(STOP_FILTERS), responses: { '200': ok('Stops document', ref('StopsDocument')), ...errors } } },
      '/api/stops/{id}': { get: { summary: 'Stop metadata (no departures, no realtime request)', parameters: [idParam('Stop', 'digitraffic-rail:HKI')], responses: { '200': ok('Stop document', ref('StopDocument')), ...errors } } },
      '/api/stops/{id}/departures': {
        get: {
          summary: 'Upcoming departures. HSL: Digitransit when configured (timetable + realtime), else trip-update predictions without scheduled time or delay; summary.departuresSource says which.',
          parameters: [idParam('Stop', 'hsl:1113131'), limitParam],
          responses: { '200': ok('Stop document', ref('StopDocument')), ...errors },
        },
      },
      '/api/disruptions': { get: { summary: 'HSL service alerts', parameters: filterParams(DISRUPTION_FILTERS), responses: { '200': ok('Disruptions document', ref('DisruptionsDocument')), ...errors } } },
      '/api/health': { get: { summary: 'Application health', responses: { '200': { description: 'Healthy', content: { 'application/json': { schema: { type: 'object' } } } } } } },
    },
    components: {
      schemas: {
        Vehicle: schema(Vehicle),
        Train: schema(Train),
        Station: schema(Station),
        StationBoard: schema(StationBoard),
        NetworkSummary: schema(NetworkSummary),
        DataSourceStatus: schema(DataSourceStatus),
        ApiError: schema(ApiError),
        Pagination: {
          type: 'object',
          properties: { total: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' }, nextOffset: { type: ['integer', 'null'] } },
        },
        SourceInfo: {
          type: 'object',
          properties: { name: { type: 'string' }, publisher: { type: 'string' }, url: { type: 'string' }, license: { type: 'string' }, attribution: { type: 'string' } },
        },
        Freshness: {
          type: 'object',
          properties: {
            fetchedAt: { type: ['string', 'null'], format: 'date-time' },
            observedAt: { type: ['string', 'null'], format: 'date-time' },
            ageSeconds: { type: ['number', 'null'] },
            stale: { type: 'boolean' },
            sources: { type: 'array', items: { type: 'object' } },
          },
        },
        RelatedLink: { type: 'object', properties: { rel: { type: 'string' }, href: { type: 'string' }, title: { type: 'string' } } },
        TrainsDocument: envelope('trains', { type: 'array', items: ref('Vehicle') }),
        TrainDocument: envelope('train', ref('Train')),
        StationBoardDocument: envelope('station-board', ref('StationBoard')),
        NetworkDocument: envelope('network', { allOf: [ref('NetworkSummary'), { type: 'object', properties: { transit: { oneOf: [ref('TransitNetworkSummary'), { type: 'null' }] } } }] }),
        TransitVehicle: schema(TransitVehicle),
        VehicleDetail: schema(VehicleDetail),
        Route: schema(Route),
        Stop: schema(Stop),
        Departure: schema(Departure),
        ServiceAlert: schema(ServiceAlert),
        TransitNetworkSummary: schema(TransitNetworkSummary),
        VehiclesDocument: envelope('vehicles', { type: 'array', items: withDistance('TransitVehicle') }),
        VehicleDocument: envelope('vehicle', ref('VehicleDetail')),
        RoutesDocument: envelope('routes', { type: 'array', items: ref('Route') }),
        RouteDocument: envelope('route', routeDetail),
        StopsDocument: envelope('stops', { type: 'array', items: withDistance('Stop') }),
        StopDocument: envelope('stop', stopDetail),
        DisruptionsDocument: envelope('disruptions', { type: 'array', items: ref('ServiceAlert') }),
      },
    },
  }
}

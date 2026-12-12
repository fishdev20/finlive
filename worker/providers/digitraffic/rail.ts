/**
 * The Digitraffic railway endpoints FinLive uses, returning validated provider records.
 */
import { UpstreamError, type DigitrafficClient } from './client'
import { DtStation, DtTrain, DtTrainLocation, parseList, type ParsedList } from './schemas'
import { GRAPHQL_PATH, fromGraphQLVehicles, vehiclesQuery, type VehicleSnapshotSource } from './graphql'
import type { z } from 'zod'

export const RAIL_ENDPOINTS = {
  locations: '/train-locations/latest',
  trainLocation: (number: number) => `/train-locations/latest/${number}`,
  graphql: GRAPHQL_PATH,
  liveTrains: '/live-trains',
  stations: '/metadata/stations',
  train: (date: string, number: number) => `/trains/${date}/${number}`,
  stationTrains: (code: string) => `/live-trains/station/${encodeURIComponent(code)}`,
} as const

export interface DigitrafficRail {
  latestLocations(signal?: AbortSignal): Promise<ParsedList<DtTrainLocation>>
  /** Latest position of one train number (all departure dates it currently runs under). */
  trainLocation(number: number, signal?: AbortSignal): Promise<ParsedList<DtTrainLocation>>
  /** Positions joined with reduced schedules in one GraphQL request (see graphql.ts). */
  vehicles(today: string, signal?: AbortSignal): Promise<VehicleSnapshotSource>
  liveTrains(signal?: AbortSignal): Promise<ParsedList<DtTrain>>
  stations(signal?: AbortSignal): Promise<ParsedList<DtStation>>
  /** Null when Digitraffic knows no such train (it answers 200 with an empty array). */
  train(date: string, number: number, signal?: AbortSignal): Promise<DtTrain | null>
  stationTrains(code: string, perDirection: number, signal?: AbortSignal): Promise<ParsedList<DtTrain>>
}

export function createDigitrafficRail(client: DigitrafficClient): DigitrafficRail {
  async function list<T>(schema: z.ZodType<T>, path: string, signal?: AbortSignal, query?: Record<string, string | number | boolean>) {
    const payload = await client.getJson(path, { signal, query })
    try {
      return parseList(schema, payload)
    } catch (cause) {
      throw new UpstreamError({
        kind: 'invalid_response',
        message: cause instanceof Error ? cause.message : 'Unexpected Digitraffic payload',
        url: client.baseUrl + path,
        retryable: false,
        cause,
      })
    }
  }

  return {
    latestLocations: (signal) => list(DtTrainLocation, RAIL_ENDPOINTS.locations, signal),
    trainLocation: (number, signal) => list(DtTrainLocation, RAIL_ENDPOINTS.trainLocation(number), signal),
    async vehicles(today, signal) {
      const payload = await client.postJson(RAIL_ENDPOINTS.graphql, { query: vehiclesQuery(today) }, { signal })
      try {
        return fromGraphQLVehicles(payload)
      } catch (cause) {
        throw new UpstreamError({
          kind: 'invalid_response',
          message: cause instanceof Error ? cause.message : 'Unexpected Digitraffic GraphQL payload',
          url: new URL(client.baseUrl).origin + RAIL_ENDPOINTS.graphql,
          retryable: false,
          cause,
        })
      }
    },
    liveTrains: (signal) => list(DtTrain, RAIL_ENDPOINTS.liveTrains, signal),
    stations: (signal) => list(DtStation, RAIL_ENDPOINTS.stations, signal),
    async train(date, number, signal) {
      const { items, rejected } = await list(DtTrain, RAIL_ENDPOINTS.train(date, number), signal)
      if (items.length === 0 && rejected > 0) {
        throw new UpstreamError({
          kind: 'invalid_response',
          message: 'Digitraffic returned a train record that failed validation',
          url: client.baseUrl + RAIL_ENDPOINTS.train(date, number),
          retryable: false,
        })
      }
      return items[0] ?? null
    },
    stationTrains: (code, perDirection, signal) =>
      list(DtTrain, RAIL_ENDPOINTS.stationTrains(code), signal, {
        arrived_trains: 0,
        departed_trains: 0,
        arriving_trains: perDirection,
        departing_trains: perDirection,
      }),
  }
}

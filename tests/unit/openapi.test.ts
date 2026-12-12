import { describe, expect, it } from 'vitest'
import { openApiDocument } from '../../worker/discovery/openapi'

describe('OpenAPI document', () => {
  const doc = openApiDocument('https://example.test') as { openapi: string; components: { schemas: Record<string, { properties?: Record<string, unknown> }> } }
  const text = JSON.stringify(doc)

  it('is 3.1 and uses JSON Schema 2020-12 nullability, not the 3.0 `nullable` keyword', () => {
    expect(doc.openapi).toBe('3.1.0')
    expect(text).not.toContain('"nullable"')
    expect(text).not.toContain('"$schema"')
  })

  it('declares nullable metrics as nullable', () => {
    const n = doc.components.schemas.NetworkSummary!.properties!
    for (const key of ['cancelledScheduled', 'runningScheduled', 'averageDelaySeconds']) {
      expect(JSON.stringify(n[key]), key).toContain('"null"')
    }
  })
})

describe('OpenAPI Phase 2', () => {
  const doc = openApiDocument('https://example.test') as { paths: Record<string, unknown>; components: { schemas: Record<string, { properties?: Record<string, unknown> }> } }
  it('documents every Phase 2 path', () => {
    for (const p of ['/api/vehicles', '/api/vehicles/{id}', '/api/routes', '/api/routes/{id}', '/api/stops', '/api/stops/{id}', '/api/stops/{id}/departures', '/api/disruptions', '/transport', '/transport/buses', '/transport/vehicles/{id}', '/routes', '/routes/{id}', '/stops/{id}', '/disruptions']) {
      expect(doc.paths[p], p).toBeDefined()
    }
  })
  it('keeps unknown vehicle values nullable', () => {
    const v = doc.components.schemas.TransitVehicle!.properties!
    for (const key of ['speedKmh', 'delaySeconds', 'headingDegrees', 'mode', 'latitude', 'occupancy']) expect(JSON.stringify(v[key]), key).toContain('"null"')
  })
})

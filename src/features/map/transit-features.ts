import type { TransitVehicle } from '@shared/domain'
import { iconName } from './transit-sprites'

/** Vehicles with a valid position as GeoJSON points; heading omitted (not 0) when unknown. */
export function vehicleFeatures(vehicles: TransitVehicle[], derived?: ReadonlyMap<string, number>): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const v of vehicles) {
    if (v.latitude === null || v.longitude === null) continue
    const heading = v.headingDegrees ?? derived?.get(v.id) ?? null
    features.push({
      type: 'Feature',
      id: v.id,
      geometry: { type: 'Point', coordinates: [v.longitude, v.latitude] },
      properties: {
        id: v.id,
        mode: v.mode ?? 'unknown',
        icon: iconName(v.mode ?? 'unknown', v.status),
        label: v.routeName ?? v.vehicleNumber ?? '',
        // Omitted, not 0, when unknown: the heading layer filters on presence.
        ...(heading !== null ? { heading, headingIcon: v.headingDegrees !== null ? 'heading' : 'heading-derived' } : {}),
      },
    })
  }
  return { type: 'FeatureCollection', features }
}

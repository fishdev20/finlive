import { AttributionControl, type Map as MlMap } from 'maplibre-gl'

/**
 * Map credits behind the "i" button. MapLibre starts them expanded, which
 * covers the map; here they start collapsed. OpenStreetMap's licence needs the
 * credit, so the button stays; the same credits are in the site navigation.
 */
export function addAttribution(map: MlMap, customAttribution: string) {
  map.addControl(new AttributionControl({ compact: true, customAttribution }), 'bottom-right')
  const collapseOnce = () => {
    const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib.maplibregl-compact')
    if (!el) return
    el.classList.remove('maplibregl-compact-show')
    map.off('styledata', collapseOnce)
    map.off('sourcedata', collapseOnce)
  }
  map.on('styledata', collapseOnce)
  map.on('sourcedata', collapseOnce)
}

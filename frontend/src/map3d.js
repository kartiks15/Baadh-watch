// Shared map code for the story page and the live map: basemaps, 3D terrain, run layers and the guided tour.
import maplibregl from 'maplibre-gl'

export const API = '/api'
export const COLOR = {
  water: '#1e4bd7', debris: '#ffd60a', cut: '#d71e1e', detour: '#ff8a00', connected: '#3fbf7f', none: '#9aa0a6',
  ink: '#111418', accent: '#0c7866',
}
export const STATUS_COLOR = { cut_off: COLOR.cut, detour: COLOR.detour, connected: COLOR.connected, no_road_pre: COLOR.none }
export const STATUS_LABEL = { cut_off: 'Cut off', detour: 'Long detour', connected: 'Connected', no_road_pre: 'No road before' }
export const RASTERS = [
  ['emsr927_agreement', 'Agreement with EMSR927'],
  ['s2_after', 'Optical after'],
  ['s2_before', 'Optical before'],
  ['s1_change', 'Radar change'],
  ['s1_after', 'Radar after'],
  ['s1_before', 'Radar before'],
  ['valley', 'Flood-reachable zone'],
]
export const VECTORS = [
  ['flood', 'Flood & debris'],
  ['buildings_affected', 'Buildings hit'],
  ['roads_blocked', 'Blocked roads'],
  ['bridges', 'Bridges'],
  ['settlements', 'Villages'],
  ['targets', 'Towns & hospitals'],
  ['breaks', 'Road break points'],
  ['roads', 'Road network'],
]
export const LABEL = Object.fromEntries([...RASTERS, ...VECTORS])

const SAT = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg'
const TOPO = ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`)
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
export const BASEMAP_CREDIT = 'Display only, not analysed: Sentinel-2 cloudless 2021 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2021) · Terrain: AWS Terrain Tiles · OpenTopoMap (CC-BY-SA) · © OpenStreetMap contributors'

export function emptyFC() { return { type: 'FeatureCollection', features: [] } }

export function baseStyle(base = 'satellite') {
  const dem = { type: 'raster-dem', tiles: [DEM], tileSize: 256, encoding: 'terrarium', maxzoom: 14 }
  return {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
      sat: { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 15,
        attribution: 'Sentinel-2 cloudless 2021 by <a href="https://s2maps.eu">EOX IT Services GmbH</a> (contains modified Copernicus Sentinel data 2021)' },
      topo: { type: 'raster', tiles: TOPO, tileSize: 256, maxzoom: 17, attribution: '© OpenStreetMap contributors, SRTM · © OpenTopoMap (CC-BY-SA)' },
      dem: { ...dem, attribution: 'Terrain: AWS Terrain Tiles' },
      hillshade: dem,
      aoi: { type: 'geojson', data: emptyFC() },
      trace: { type: 'geojson', data: emptyFC() },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#d9dcd6' } },
      { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: base === 'satellite' ? 'visible' : 'none' },
        paint: { 'raster-saturation': -0.15, 'raster-contrast': 0.05 } },
      { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: base === 'topo' ? 'visible' : 'none' },
        paint: { 'raster-saturation': -0.45, 'raster-contrast': -0.08 } },
      { id: 'hillshade', type: 'hillshade', source: 'hillshade',
        paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#1b2230', 'hillshade-highlight-color': '#ffffff' } },
      { id: 'aoi-fill', type: 'fill', source: 'aoi', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.06 } },
      { id: 'aoi', type: 'line', source: 'aoi', paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [3, 2] } },
    ],
  }
}

export function setBase(m, base) {
  if (!m?.getLayer('sat')) return
  m.setLayoutProperty('sat', 'visibility', base === 'satellite' ? 'visible' : 'none')
  m.setLayoutProperty('topo', 'visibility', base === 'topo' ? 'visible' : 'none')
}

/** Drape everything on the terrain and tilt the camera (or flatten it again). */
export function set3D(m, on, { animate = true } = {}) {
  if (!m) return
  const apply = () => {
    if (on) {
      m.setTerrain({ source: 'dem', exaggeration: 1.5 })
      try {
        m.setSky({ 'sky-color': '#b9d3e8', 'sky-horizon-blend': 0.6, 'horizon-color': '#eef1ee', 'horizon-fog-blend': 0.7,
          'fog-color': '#e3e7e2', 'fog-ground-blend': 0.25 })
      } catch { /* older style spec: no sky */ }
      if (animate) m.easeTo({ pitch: Math.max(m.getPitch(), 58), bearing: m.getBearing() || -18, duration: 1400 })
    } else {
      m.setTerrain(null)
      if (animate) m.easeTo({ pitch: 0, bearing: 0, duration: 900 })
    }
  }
  // the style may still be busy (sources being added); try again once the map settles
  try { apply() } catch { m.once('idle', () => { try { apply() } catch { /* map was removed */ } }) }
}

export function createMap(container, { center = [85.2, 28.04], zoom = 9.2, base = 'satellite', cooperative = false } = {}) {
  const m = new maplibregl.Map({
    container, style: baseStyle(base), center, zoom, maxPitch: 78, attributionControl: { compact: true },
    cooperativeGestures: cooperative,
  })
  m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right')
  return m
}

export function bboxFC([w, s, e, n]) {
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }] }
}

export function layerIds(id) {
  if (RASTERS.some(([r]) => r === id)) return [`r-${id}`]
  if (id === 'settlements') return ['v-settlements', 'v-settlements-label']
  if (id === 'targets') return ['v-targets', 'v-targets-label']
  if (id === 'flood') return ['v-flood', 'v-flood-line']
  return [`v-${id}`]
}

export function clearRunLayers(m) {
  if (!m?.getStyle()) return
  for (const lid of m.getStyle().layers.map((l) => l.id)) if (/^(r-|v-|t-)/.test(lid)) m.removeLayer(lid)
  for (const sid of Object.keys(m.getStyle().sources)) if (sid.startsWith('src-')) m.removeSource(sid)
}

const ALL_VECTORS = ['roads', 'flood', 'buildings_affected', 'roads_blocked', 'bridges', 'breaks', 'targets', 'settlements']

/** Add a finished run's rasters and GeoJSON layers. `vectors` limits which (large) GeoJSON files are loaded. */
export function addRunLayers(m, s, visible, opacity, { vectors = ALL_VECTORS, rasters = RASTERS.map(([r]) => r) } = {}) {
  const base = `${API}/runs/${s.id}/files/`
  clearRunLayers(m)
  const vis = (id) => (visible[id] ? 'visible' : 'none')
  for (const [id] of [...RASTERS].reverse()) {
    if (!rasters.includes(id)) continue
    m.addSource(`src-${id}`, { type: 'image', url: base + `${id}.png`, coordinates: s.grid.corners })
    m.addLayer({ id: `r-${id}`, type: 'raster', source: `src-${id}`, layout: { visibility: vis(id) }, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0 } })
  }
  const has = (id) => vectors.includes(id)
  for (const id of ALL_VECTORS) if (has(id)) m.addSource(`src-${id}`, { type: 'geojson', data: base + `${id}.geojson` })
  const add = (id, layer) => { if (has(id)) m.addLayer(layer) }
  add('roads', { id: 'v-roads', type: 'line', source: 'src-roads', layout: { visibility: vis('roads') }, paint: { 'line-color': '#f4f1e8', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 2], 'line-opacity': 0.7 } })
  add('flood', { id: 'v-flood', type: 'fill', source: 'src-flood', layout: { visibility: vis('flood') }, paint: {
    'fill-color': ['match', ['get', 'class'], 'water', COLOR.water, COLOR.debris],
    'fill-opacity': ['match', ['get', 'confidence'], 'high', 0.8, 'medium', 0.65, 0.45] } })
  add('flood', { id: 'v-flood-line', type: 'line', source: 'src-flood', layout: { visibility: vis('flood') }, paint: { 'line-color': ['match', ['get', 'class'], 'water', '#0b2a8a', '#8a6d00'], 'line-width': 0.6 } })
  add('buildings_affected', { id: 'v-buildings_affected', type: 'fill', source: 'src-buildings_affected', layout: { visibility: vis('buildings_affected') }, paint: {
    'fill-color': ['match', ['get', 'status'], 'in_water', '#0b2a8a', 'in_debris', '#7a2e0e', '#ff8a00'], 'fill-opacity': 0.9 } })
  add('roads_blocked', { id: 'v-roads_blocked', type: 'line', source: 'src-roads_blocked', layout: { visibility: vis('roads_blocked'), 'line-cap': 'round' }, paint: { 'line-color': COLOR.cut, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 14, 6] } })
  add('bridges', { id: 'v-bridges', type: 'line', source: 'src-bridges', layout: { visibility: vis('bridges') }, paint: {
    'line-color': ['match', ['get', 'status'], 'likely_damaged', COLOR.cut, '#ffffff'], 'line-width': 6, 'line-dasharray': [1, 0.6] } })
  add('breaks', { id: 'v-breaks', type: 'circle', source: 'src-breaks', layout: { visibility: vis('breaks') }, paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': COLOR.cut, 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' } })
  add('targets', { id: 'v-targets', type: 'circle', source: 'src-targets', minzoom: 10, layout: { visibility: vis('targets') }, paint: { 'circle-radius': 7, 'circle-color': ['match', ['get', 'kind'], 'hospital', '#ffffff', COLOR.ink], 'circle-stroke-color': ['match', ['get', 'kind'], 'hospital', COLOR.cut, '#ffffff'], 'circle-stroke-width': 2.5 } })
  add('targets', { id: 'v-targets-label', type: 'symbol', source: 'src-targets', minzoom: 10, layout: { visibility: vis('targets'), 'text-field': ['concat', ['match', ['get', 'kind'], 'hospital', '✚ ', ''], ['get', 'name']], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#111418', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } })
  const affected = ['in', ['get', 'status'], ['literal', ['cut_off', 'detour']]]
  add('settlements', { id: 'v-settlements', type: 'circle', source: 'src-settlements', layout: { visibility: vis('settlements'), 'circle-sort-key': ['case', affected, 1, 0] }, paint: {
    'circle-radius': ['case', affected, ['interpolate', ['linear'], ['get', 'est_people'], 0, 5, 500, 8, 3000, 13], 3.5],
    'circle-color': ['match', ['get', 'status'], 'cut_off', STATUS_COLOR.cut_off, 'detour', STATUS_COLOR.detour, 'connected', STATUS_COLOR.connected, STATUS_COLOR.no_road_pre],
    'circle-opacity': ['case', affected, 1, 0.6],
    'circle-stroke-color': '#fff', 'circle-stroke-width': ['case', affected, 2, 0.8], 'circle-stroke-opacity': ['case', affected, 1, 0.7] } })
  add('settlements', { id: 'v-settlements-label', type: 'symbol', source: 'src-settlements', minzoom: 10.5, filter: ['in', ['get', 'status'], ['literal', ['cut_off', 'detour']]], layout: { visibility: vis('settlements'), 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#111418', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } })
  if (!m.getLayer('t-trace')) {
    m.addLayer({ id: 't-trace', type: 'line', source: 'trace', filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#ffffff', 'line-width': 4 } })
    m.addLayer({ id: 't-trace-pts', type: 'circle', source: 'trace', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 6, 'circle-color': COLOR.ink, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
  }
}

export function fmt(v, d = 0) { return v == null ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }) }
export function fmtDate(d) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const NE_DIGITS = '०१२३४५६७८९'
const careName = (n) => (!n || n === 'Hospital' ? 'the nearest hospital' : n)
export function neDigits(v) { return String(v).replace(/\d/g, (d) => NE_DIGITS[d]) }

// ------------------------------------------------------------------ guided tour

/** Load what the tour needs beyond the run summary. */
export async function loadTour(runId, summary, placeName) {
  const get = (n) => fetch(`${API}/runs/${runId}/files/${n}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  const [flood, breaks, targets] = await Promise.all([get('flood.geojson'), get('breaks.geojson'), get('targets.geojson')])
  return buildTour(summary, { flood, breaks, targets, placeName })
}

function ringBounds(geom) {
  const pts = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates.flatMap((p) => p[0])
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const [x, y] of pts) { w = Math.min(w, x); s = Math.min(s, y); e = Math.max(e, x); n = Math.max(n, y) }
  return [(w + e) / 2, (s + n) / 2]
}

/** Camera stops that walk through a finished run: where it hit, where the road breaks, who is cut off, and the care they lost. */
export function buildTour(s, { flood, breaks, targets, placeName } = {}) {
  const c = s.network.counts
  const d = s.detect
  const b = s.buildings
  const km = Object.values(s.roads.km_by_class).reduce((a, v) => a + v, 0)
  const [w, so, e, n] = s.bbox
  const bounds = [[w, so], [e, n]]
  const passes = s.pairs.reduce((a, p) => a + 1 + p.pres.length, 0)
  const cut = s.network.settlements.filter((r) => r.status === 'cut_off').sort((a, z) => z.est_people - a.est_people)
  const stops = [{
    key: 'overview', bounds, pitch: 0, bearing: 0,
    title: `${placeName || 'The flood'}, ${fmtDate(s.event_date)}`,
    text: `${passes} radar passes compared, before and after. ${fmt(d.affected_ha)} hectares of ground flooded or buried, ` +
      `${fmt(d.high_conf_ha)} of them confirmed by two or more sources.`,
    layers: ['flood', 'settlements'],
  }]

  // where it hit: the 0.03° cell with the most flooded or buried ground
  if (flood?.features?.length) {
    const cells = new Map()
    for (const f of flood.features) {
      const [x, y] = ringBounds(f.geometry)
      const k = `${Math.round(x / 0.03)},${Math.round(y / 0.03)}`
      const v = cells.get(k) || { a: 0, x: 0, y: 0 }
      const a = f.properties.area_ha || 0
      cells.set(k, { a: v.a + a, x: v.x + x * a, y: v.y + y * a })
    }
    const best = [...cells.values()].sort((p, q) => q.a - p.a)[0]
    if (best?.a > 0) {
      stops.push({
        key: 'where', center: [best.x / best.a, best.y / best.a], zoom: 12.4, pitch: 60, bearing: -28,
        title: 'Where it hit',
        text: `Yellow is debris and scoured ground, ${fmt(d.debris_ha)} ha in all. Blue is new water, ${fmt(d.water_ha)} ha. ` +
          'Radar saw it through the monsoon cloud; an AI water model and optical images voted on every pixel.',
        layers: ['flood', 'roads_blocked'],
      })
    }
  }

  // where the road breaks: the break point that cuts off the most people
  if (breaks?.features?.length) {
    const people = new Map(cut.map((r) => [r.name, r.est_people]))
    const groups = new Map()
    for (const f of breaks.features) {
      const [x, y] = f.geometry.coordinates
      const k = `${x.toFixed(3)},${y.toFixed(3)}`
      const g = groups.get(k) || { x, y, road: f.properties.road, bridge: f.properties.bridge, villages: 0, people: 0 }
      g.villages += 1
      g.people += people.get(f.properties.settlement) || 0
      groups.set(k, g)
    }
    const g = [...groups.values()].sort((p, q) => q.people - p.people || q.villages - p.villages)[0]
    if (g) {
      stops.push({
        key: 'break', center: [g.x, g.y], zoom: 12.7, pitch: 52, bearing: 24,
        title: g.road ? `${g.road}: the road breaks here` : 'The road breaks here',
        text: `${g.villages} ${g.villages === 1 ? 'village loses' : 'villages lose'} the road at this point${String(g.bridge) === 'true' ? ', a bridge' : ''}` +
          `${g.people ? `, about ${fmt(g.people)} people` : ''}. Across the valley ${fmt(km)} km of road look blocked and ` +
          `${s.bridges.likely_damaged} of ${s.bridges.total} bridges look damaged.`,
        layers: ['flood', 'roads_blocked', 'bridges', 'breaks', 'settlements'],
      })
    }
  }

  // who is cut off: the village with the most people, and the care it lost
  const top = cut[0]
  if (top) {
    stops.push({
      key: 'village', center: [top.lon, top.lat], zoom: 13.0, pitch: 50, bearing: -30,
      title: top.name_en || top.name, sub: top.name_en && top.name !== top.name_en ? top.name : null,
      text: `About ${fmt(top.est_people)} people. Before the flood: ${top.pre_km} km by road to ${careName(top.nearest)}. Now: no road route.` +
        (top.cause ? (top.cause.km_along_route ? ` The road breaks ${top.cause.km_along_route} km along the way` : ' The road is cut right at the village') +
          `${top.cause.road ? `, on the ${top.cause.road}` : ''}.` : ''),
      layers: ['flood', 'roads_blocked', 'settlements', 'targets', 'breaks'],
    })
    const care = targets?.features?.find((f) => f.properties.name === top.nearest)
    if (care) {
      stops.push({
        key: 'care', center: care.geometry.coordinates, zoom: 12.6, pitch: 48, bearing: 12,
        title: top.nearest,
        text: `${fmt(c.hospital_access_lost)} villages can no longer reach any hospital by road. ${fmt(c.detour)} more face long detours.`,
        layers: ['flood', 'roads_blocked', 'settlements', 'targets'],
      })
    }
  }

  stops.push({
    key: 'summary', bounds, pitch: 48, bearing: -14,
    title: `${fmt(c.cut_off)} villages cut off`,
    text: `About ${fmt(c.people_cut_off)} people lost their road to a town or hospital. ${fmt(b.in_water + b.in_debris)} buildings were hit. ` +
      'The ranked list is ready for field and helicopter teams.',
    layers: ['flood', 'roads_blocked', 'bridges', 'settlements', 'targets'],
  })
  return stops
}

/** Fly to one stop; resolves when the camera arrives. */
export function flyToStop(m, stop, { duration = 4200, padding = 40 } = {}) {
  return new Promise((resolve) => {
    let cam = { center: stop.center, zoom: stop.zoom }
    if (stop.bounds) {
      const fit = m.cameraForBounds(stop.bounds, { padding, bearing: stop.bearing })
      cam = { center: fit.center, zoom: fit.zoom - (stop.pitch > 0 ? 0.35 : 0) }
    }
    const done = () => { m.off('moveend', done); resolve() }
    m.on('moveend', done)
    m.flyTo({ ...cam, pitch: stop.pitch, bearing: stop.bearing, duration, curve: 1.3, essential: true })
  })
}

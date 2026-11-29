import { useCallback, useEffect, useRef, useState } from 'react'
import { API, COLOR, STATUS_COLOR, addRunLayers, createMap, fmt, layerIds, loadTour, neDigits, set3D } from './map3d'
import Tour from './Tour'
import './landing.css'

const PLACE = 'Bhote Koshi–Trishuli flood'
const REPO = 'https://github.com/kartiks15/Baadh-watch'
const MODES = [['damage', 'Damage'], ['s1_before', 'Radar before'], ['s1_after', 'Radar after'], ['s2_after', 'Optical after']]
const DAMAGE = ['flood', 'roads_blocked', 'bridges', 'breaks', 'settlements', 'targets']
const IMAGERY = ['s1_before', 's1_after', 's2_after']
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const isNe = (t) => /[ऀ-ॿ]/.test(t || '')
const careName = (n) => (!n || n === 'Hospital' ? 'the nearest hospital' : n)
const breakText = (cause) => {
  if (!cause) return ''
  if (!cause.km_along_route) return `The road is cut right at the village${cause.road ? `, on the ${cause.road}` : ''}.`
  return `The road breaks ${cause.km_along_route} km along the way${cause.road ? `, on the ${cause.road}` : ''}.`
}

export default function Landing() {
  const [c, setC] = useState(null)
  const hero = useRef({})
  useEffect(() => {
    document.title = 'Baadhi Watch: who the flood cut off'
    fetch('/story/case.json').then((r) => r.json()).then(setC).catch(() => setC(null))
  }, [])
  useReveal(c)
  const mapHref = c ? `#/map?run=${c.run_id}` : '#/map'

  return (
    <div className="lp">
      <a className="lp-skip" href="#story">Skip to the story</a>
      <header className="lp-head">
        <a className="lp-mark" href="#/"><Mark />Baadhi Watch</a>
        <nav className="lp-tab" aria-label="Sections">
          <a href="#where">The flood</a><a href="#cutoff">Cut off</a><a href="#checks">Checks</a>
        </nav>
        <a className="lp-btn lp-btn-light lp-head-cta" href={mapHref}>Open the live map</a>
      </header>

      <section className="lp-band" aria-label="3D map of the Trishuli flood">
        <HeroMap c={c} api={hero} />
      </section>

      <section className="lp-masthead" id="story">
        <div className="lp-stand">
          <p>Baadhi Watch reads free Sentinel radar, optical images, elevation and the map from before a flood, and finds the villages that lost their road to a town or hospital. Baadhi is Nepali for flood.</p>
          <div className="lp-actions">
            <button type="button" className="lp-btn" onClick={() => hero.current.tour?.()}><Play />Take the tour</button>
            <a className="lp-link" href={mapHref}>Open the live map</a>
          </div>
        </div>
        <h1 className="lp-title"><span className="ln"><span>Who the flood</span></span><span className="ln"><span>cut off</span></span></h1>
      </section>

      <Stats c={c} />
      <Where c={c} />
      <What c={c} />
      <Board c={c} onFly={(r) => hero.current.fly?.(r)} />
      <How />
      <Proof c={c} />
      <Features mapHref={mapHref} />
      <Limits />
      <Cta mapHref={mapHref} />
      <Footer mapHref={mapHref} />
    </div>
  )
}

// ------------------------------------------------------------------ hero map

function HeroMap({ c, api }) {
  const el = useRef(null)
  const orbit = useRef(!reduced())
  const onScreen = useRef(true)
  const [map, setMap] = useState(null)
  const [summary, setSummary] = useState(null)
  const [mode, setMode] = useState('damage')
  const [is3D, setIs3D] = useState(true)
  const [stops, setStops] = useState(null)
  const [touring, setTouring] = useState(false)
  const [only, setOnly] = useState(null)

  useEffect(() => {
    const m = createMap(el.current, { center: [85.2, 28.04], zoom: 9.6, cooperative: true })
    m.on('load', () => {
      set3D(m, true, { animate: false })
      const wide = el.current.clientWidth > 900
      const cam = m.cameraForBounds([[84.93, 27.78], [85.45, 28.3]], { padding: wide ? { top: 60, bottom: 40, left: 320, right: 60 } : 20, bearing: 16 })
      m.jumpTo({ center: cam.center, zoom: cam.zoom + 0.3, pitch: 58, bearing: 16 })
      el.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
      setMap(m)
    })
    const halt = () => { orbit.current = false }
    m.on('mousedown', halt); m.on('touchstart', halt); m.on('wheel', halt)
    const io = new IntersectionObserver(([e]) => { onScreen.current = e.isIntersecting })
    io.observe(el.current)
    if (new URLSearchParams(window.location.search).has('debug')) window.__bwHero = m
    return () => { io.disconnect(); m.remove() }
  }, [])

  // the case-study run, if this server has it
  useEffect(() => {
    if (!map || !c) return
    let dead = false
    fetch(`${API}/runs/${c.run_id}`).then((r) => (r.ok ? r.json() : null)).then((r) => {
      if (dead || r?.state?.status !== 'done' || !r.summary) return
      addRunLayers(map, r.summary, {}, 0.85, { vectors: DAMAGE, rasters: IMAGERY })
      setSummary(r.summary)
    }).catch(() => {})
    return () => { dead = true }
  }, [map, c])

  useEffect(() => {
    if (!map || !summary) return
    const show = new Set(touring && only ? only : mode === 'damage' ? DAMAGE : ['settlements', 'targets'])
    for (const id of DAMAGE) for (const lid of layerIds(id)) if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', show.has(id) ? 'visible' : 'none')
    for (const id of IMAGERY) if (map.getLayer(`r-${id}`)) map.setLayoutProperty(`r-${id}`, 'visibility', !touring && mode === id ? 'visible' : 'none')
  }, [map, summary, mode, only, touring])

  // a slow orbit until someone touches the map
  useEffect(() => {
    if (!map) return
    let raf, last = performance.now()
    const step = (t) => {
      const dt = Math.min(t - last, 100)
      last = t
      if (orbit.current && !touring && onScreen.current && !map.isMoving()) map.setBearing(map.getBearing() + dt * 0.0016)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [map, touring])

  const toBand = () => el.current?.closest('.lp-band')?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' })

  const startTour = useCallback(async () => {
    if (!map || !summary) return
    orbit.current = false
    toBand()
    if (!is3D) { set3D(map, true, { animate: false }); setIs3D(true) }
    const s = stops || await loadTour(summary.id, summary, PLACE)
    setStops(s)
    setTouring(true)
  }, [map, summary, stops, is3D])

  api.current = {
    tour: startTour,
    fly: (r) => {
      if (!map) return
      orbit.current = false
      setTouring(false); setMode('damage'); toBand()
      map.flyTo({ center: [r.lon, r.lat], zoom: 13.4, pitch: is3D ? 60 : 0, bearing: map.getBearing(), duration: reduced() ? 0 : 3200 })
    },
  }

  const toggle3D = () => { orbit.current = false; set3D(map, !is3D); setIs3D(!is3D) }
  const counts = c?.counts

  return (
    <div className="hm" data-ui>
      <div ref={el} className="hm-canvas" />
      {!touring && (
        <div className="hm-card">
          <div className="hm-num">{fmt(counts?.cut_off)}</div>
          <div className="hm-label">villages cut off</div>
          <p>About {fmt(counts?.people_cut_off)} people lost their road to a town or hospital.</p>
          {counts && <p className="hm-ne" lang="ne">सडक सम्पर्क टुटेका बस्ती: {neDigits(counts.cut_off)}</p>}
        </div>
      )}
      <div className="hm-tools">
        <button type="button" className="hm-tour" onClick={startTour} disabled={!summary}
          title={summary ? 'Fly through the flood' : 'The live engine is not reachable'}><Play />Tour</button>
        <button type="button" onClick={toggle3D} disabled={!map} aria-pressed={is3D}>{is3D ? '2D' : '3D'}</button>
      </div>
      {!touring && (
        <div className="hm-modes" role="group" aria-label="What the map shows">
          {MODES.map(([k, l]) => (
            <button type="button" key={k} className={mode === k ? 'on' : ''} aria-pressed={mode === k} disabled={!summary}
              onClick={() => { orbit.current = false; setMode(k) }}>{l}</button>
          ))}
        </div>
      )}
      <div className="hm-legend" aria-label="Legend">
        <span><i style={{ background: COLOR.debris }} />Debris</span>
        <span><i style={{ background: COLOR.water }} />Water</span>
        <span><i className="ln" style={{ background: COLOR.cut }} />Road blocked</span>
        <span><i className="ci" style={{ background: STATUS_COLOR.cut_off }} />Cut off</span>
        <span><i className="ci" style={{ background: STATUS_COLOR.detour }} />Detour</span>
      </div>
      {touring && stops && (
        <Tour map={map} stops={stops} onLayers={setOnly} padding={{ top: 60, bottom: 60, left: 40, right: 40 }}
          onClose={() => { setTouring(false); setOnly(null) }} />
      )}
    </div>
  )
}

// ------------------------------------------------------------------ sections

function Stats({ c }) {
  return (
    <section className="lp-stats" aria-labelledby="stats-h">
      <h2 id="stats-h" className="lp-h" data-reveal><span>Trishuli, 26 August 2026</span></h2>
      <div className="mosaic" data-reveal>
        <img src="/story/result.jpg" width="1200" height="675" alt="Satellite view of the Trishuli River near Devighat after the flood, with the detected debris in yellow and new water in blue" />
        <div className="tile tile-red">
          <b>{fmt(c?.counts.cut_off)}</b>
          <p>villages lost their road to a town or hospital, about {fmt(c?.counts.people_cut_off)} people.</p>
        </div>
        <div className="tile tile-blue">
          <b>{fmt(c?.detect.affected_ha)} ha</b>
          <p>of ground flooded or buried, found from raw radar in under nine minutes.</p>
        </div>
      </div>
      <p className="lp-caption" data-reveal><span>The Trishuli near Devighat, Nuwakot, on 27 August 2026 (Sentinel-2), with what Baadhi Watch found: yellow is debris, blue is new water.</span></p>
    </section>
  )
}

function Where({ c }) {
  const [kind, setKind] = useState('optical')
  const optical = kind === 'optical'
  const clear = c?.s2_note.match(/([\d.]+)% of area clear/)?.[1]
  return (
    <section className="lp-where lp-page" id="where" aria-labelledby="where-h">
      {clear && <p className="side-fig" data-reveal><b>{clear}%</b><span>of the valley was clear of cloud in both optical images. Radar saw all of it.</span></p>}
      <div className="lp-axis" data-reveal>
        <h2 id="where-h" className="lp-h">Where it hit</h2>
        <div className="cols">
          <p>Monsoon cloud hid most of the valley from optical satellites. Sentinel-1 radar sees through it: Baadhi Watch compares passes made from the same orbit before and after the flood, so the only thing that changed is the ground.</p>
          <p>Each pixel then gets three votes: an AI water model trained on Sen1Floods11, the radar change, and the optical change where the sky was clear. A vote counts only where water can physically reach, worked out from the Copernicus elevation model.</p>
        </div>
      </div>
      <div className="where-fig" data-reveal>
        <div className="seg" role="group" aria-label="Image type">
          <button type="button" className={optical ? 'on' : ''} aria-pressed={optical} onClick={() => setKind('optical')}>Optical</button>
          <button type="button" className={!optical ? 'on' : ''} aria-pressed={!optical} onClick={() => setKind('radar')}>Radar</button>
        </div>
        {optical ? (
          <Swipe key="o" before="/story/s2_before.jpg" after="/story/s2_after.jpg" labels={['Before, 23 Jul to 12 Aug', 'After, 27 Aug']}
            alt={['Sentinel-2 image of the Trishuli near Devighat before the flood: a narrow river', 'Sentinel-2 image after the flood: the river bed widened and grey with debris']} />
        ) : (
          <Swipe key="r" before="/story/s1_before.jpg" after="/story/s1_after.jpg" labels={['Radar, 16 Aug', 'Radar, 28 Aug']}
            alt={['Sentinel-1 radar image of the same area before the flood', 'Sentinel-1 radar image after the flood']} />
        )}
        <p className="lp-caption">Drag across the picture to compare. {c ? `${c.passes} radar passes on two orbit tracks were compared.` : ''}</p>
      </div>
    </section>
  )
}

function Swipe({ before, after, labels, alt }) {
  const [pos, setPos] = useState(50)
  return (
    <figure className="swipe" data-ui>
      <img src={after} alt={alt[1]} width="1200" height="675" loading="lazy" />
      <img src={before} alt={alt[0]} width="1200" height="675" loading="lazy" className="swipe-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
      <span className="swipe-tag l">{labels[0]}</span><span className="swipe-tag r">{labels[1]}</span>
      <span className="swipe-handle" style={{ left: `${pos}%` }} aria-hidden="true" />
      <input type="range" min="0" max="100" value={pos} onChange={(e) => setPos(+e.target.value)} aria-label="Slide between before and after" />
    </figure>
  )
}

function What({ c }) {
  const b = c?.buildings
  return (
    <section className="lp-what" aria-labelledby="what-h">
      <h2 id="what-h" className="lp-h" data-reveal><span>What it hit</span></h2>
      <div className="what-grid" data-reveal>
        <div className="what-big"><b>{fmt(b && b.in_water + b.in_debris)}</b><p>buildings hit by water or debris, counted on OpenStreetMap as it stood on {c ? '1 August 2026' : 'the day before'}.</p></div>
        <ul className="what-list">
          <li><b>{fmt(b?.at_risk)}</b><span>more buildings within 30 metres of the flood</span></li>
          <li><b>{fmt(c?.roads_km)} km</b><span>of road likely blocked</span></li>
          <li><b>{fmt(c?.bridges.likely_damaged)} of {fmt(c?.bridges.total)}</b><span>bridges likely damaged or washed out</span></li>
          <li><b>{fmt(c?.counts.hospital_access_lost)}</b><span>villages left with no road to any hospital</span></li>
        </ul>
      </div>
    </section>
  )
}

function Board({ c, onFly }) {
  const [open, setOpen] = useState(3)
  const rows = c?.board || []
  return (
    <section className="lp-board" id="cutoff" aria-labelledby="board-h">
      <div className="lp-axis" data-reveal>
        <h2 id="board-h" className="lp-h">Who is cut off</h2>
        <p className="lp-lead">Every village is routed to the nearest town or hospital, before the flood and after it. These lost the route. The first break on each route tells a crew where to start.</p>
      </div>
      <div className="board" data-ui role="list" data-reveal>
        {rows.map((r, k) => (
          <div role="listitem" key={r.name + k} className={`row ${open === k ? 'open' : ''}`}>
            <button type="button" className="row-main" aria-expanded={open === k} onClick={() => setOpen(k)}>
              <span className="b-name">{r.name_en || r.name}</span>
              <span className="b-fact">{fmt(r.est_people)} people</span>
              <span className="b-fact">{r.pre_km} km before</span>
              <span className="b-fact" lang={isNe(r.nearest) ? 'ne' : undefined}>{careName(r.nearest)}</span>
              <span className="b-status" style={{ background: STATUS_COLOR[r.status] }}>{r.status === 'cut_off' ? 'Cut off' : 'Detour'}</span>
            </button>
            {open === k && (
              <div className="b-detail">
                <p>
                  {r.name_en && r.name !== r.name_en && <span lang="ne">{r.name} · </span>}
                  About {fmt(r.est_people)} people. Before the flood: {r.pre_km} km by road to <span lang={isNe(r.nearest) ? 'ne' : undefined}>{careName(r.nearest)}</span>. Now: no road route. {breakText(r.cause)}
                  {r.hospital_lost ? ' No hospital is reachable by road.' : ''}
                </p>
                <button type="button" className="lp-btn lp-btn-light" onClick={() => onFly(r)}>Show on the 3D map</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {c && <p className="lp-caption board-foot" data-reveal><span>The {rows.length} largest of {c.counts.cut_off} villages cut off; {c.counts.detour} more face long detours. The live map lists them all and exports the list as CSV and KML.</span></p>}
    </section>
  )
}

function How() {
  const steps = [
    ['First, radar sees through cloud.', 'Sentinel-1 passes from the same orbit, before and after, so only the ground has changed.'],
    ['Then three sources vote.', 'An AI water model, radar change and optical change, counted only where water can reach.'],
    ['Next, the flood cuts the map.', 'Buildings, roads and bridges from OpenStreetMap as it stood before the flood.'],
    ['Last, every village is re-routed.', 'To the nearest town or hospital, before and after. Lost routes become the priority list.'],
  ]
  return (
    <section className="lp-how" id="method" aria-label="How it works">
      {steps.map(([h, p], k) => (
        <div key={h} className="stair" style={{ '--k': k }} data-reveal>
          <h3 className={k === steps.length - 1 ? 'accent' : ''}>{h}</h3>
          <p>{p}</p>
        </div>
      ))}
    </section>
  )
}

function Proof({ c }) {
  const e = c?.eval
  const m = c?.model
  const two = (v) => (v == null ? '–' : v.toFixed(2))
  const kinds = [
    ['Flood extent', [`F1 score ${two(e?.extent.f1)}`, `Overlap (IoU) ${two(e?.extent.iou)}`, `Precision ${two(e?.extent.precision)}`, `Recall ${two(e?.extent.recall)}`, `Recall within two pixels ${two(e?.extent_2px_tolerance.recall)}`]],
    ['Damaged buildings', [`${fmt(e?.buildings.inside_our_affected_area)} of ${fmt(e?.buildings.ems_damaged_or_destroyed)} found`, `${e ? Math.round(e.buildings.recall * 100) : '–'} percent`]],
    ['Blocked roads', [`${fmt(e?.roads.our_blocked_km_matching_ems, 1)} of ${fmt(e?.roads.ems_affected_km, 1)} km agree`]],
    ['Water model', [`Bolivia flood, never seen: IoU ${two(m?.bolivia.iou_water)}`, `Held-out test chips: IoU ${two(m?.test.iou_water)}`, 'Trained on Sen1Floods11']],
  ]
  return (
    <section className="lp-proof" id="checks" aria-labelledby="proof-h">
      <div className="proof-head" data-reveal>
        <h2 id="proof-h" className="lp-h">Checked against Copernicus</h2>
        <p>After the run, never during it, the result is scored against the official Copernicus EMS rapid maps of this flood (EMSR927). Nothing was tuned on them.</p>
      </div>
      <div className="proof-cols" data-reveal>
        {kinds.map(([k, names]) => (
          <ul key={k}><li className="kind">{k}</li>{names.map((n) => <li key={n}>{n}</li>)}</ul>
        ))}
      </div>
    </section>
  )
}

function Features({ mapHref }) {
  const rows = [
    ['Situation report', 'One page in English and नेपाली. The AI writes placeholders and code fills every number from the map, so it cannot invent one.', 'English, नेपाली, print to PDF'],
    ['Ask the map', 'A copilot that answers from this run’s numbers only, and says so when the map cannot tell.', 'Grounded, bilingual, no invented figures'],
    ['Field exports', 'The priority list as CSV, the cut-off villages as KML for Google Earth or a phone, the flood as GeoJSON.', 'CSV, KML, GeoJSON'],
    ['Trace the flow', 'Pick a point upstream and see which villages lie below it, in the order water would reach them.', 'Copernicus DEM, flow path, arrival order'],
  ]
  return (
    <section className="lp-features" aria-labelledby="feat-h">
      <div className="feat-cell" data-reveal>
        <h2 id="feat-h" className="lp-h zig"><span>Ready for the</span><span>first morning</span></h2>
        <div className="feat-foot">
          <p>Every number in the report is filled in from the map. Print it, send it, or load the list into a phone.</p>
          <a className="lp-btn" href={mapHref}>Open the live map</a>
        </div>
      </div>
      <div className="feat-rows">
        {rows.map(([t, p, terms]) => (
          <div key={t} className="feat-row" data-reveal>
            <h3>{t}</h3><p>{p}</p><p className="terms">{terms}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function Limits() {
  const items = [
    ['It maps the aftermath.', 'Sentinel-1 revisits every 6 to 12 days, so it cannot warn of a lake outburst before it happens.'],
    ['Steep slopes hide ground.', 'Radar shadow and layover hide parts of narrow gorges. The live map reports how much of the valley floor was seen.'], // taste-skill-ignore: radar term
    ['Debris can look like wet soil.', 'Rain between two radar passes can look like change. Three independent votes keep most of it out, not all of it.'],
    ['Bridges are inferred.', 'A 20 m pixel cannot see a bridge deck, so a bridge is marked likely damaged when it touches a hit channel.'],
    ['Maps have gaps.', 'Trails, footbridges and new houses are often missing from OpenStreetMap, and what is not mapped cannot be routed.'],
    ['People are estimated.', 'Mapped buildings times 4.4, the average household in Nepal. A proxy, not a census.'],
  ]
  return (
    <section className="lp-limits lp-page" aria-labelledby="lim-h">
      <div className="lp-axis" data-reveal>
        <h2 id="lim-h" className="lp-h">What it cannot do</h2>
        <div className="lim-cols">
          {items.map(([h, p]) => <div key={h}><h3>{h}</h3><p>{p}</p></div>)}
        </div>
      </div>
    </section>
  )
}

function Cta({ mapHref }) {
  return (
    <section className="lp-cta" aria-label="Open the live map">
      <div className="strip" data-reveal>
        <img src="/story/s1_before.jpg" width="1200" height="675" loading="lazy" alt="Sentinel-1 radar image of the Trishuli valley before the flood" />
        <img src="/story/s1_change.jpg" width="1200" height="675" loading="lazy" alt="Radar change between before and after: red and cyan streaks along the river" />
        <img src="/story/emsr927_agreement.jpg" width="1200" height="675" loading="lazy" alt="Agreement with Copernicus EMS: green where both found the flood, red only Baadhi Watch, blue only Copernicus" />
      </div>
      <div className="cta-band" data-reveal>
        <p className="cta-say">The map is live. <a href={mapHref}>Fly the Trishuli valley yourself</a>, or open the Chamoli flood of 2021 from its history.</p>
        <p className="cta-small">New areas run from raw Sentinel data in a few minutes on your own copy; finished runs open at once. An educational prototype, not an operational tool.</p>
      </div>
    </section>
  )
}

function Footer({ mapHref }) {
  return (
    <footer className="lp-foot">
      <div className="foot-top">
        <div className="foot-notes">
          <p><Mark />Baadhi Watch. Baadhi (<span lang="ne">बाढी</span>) is Nepali for flood.</p>
          <p>Built in twelve hours by a team of two for the Multimodal AI Hackathon 2026, Track B. Placed fifth overall.</p>
        </div>
        <a className="foot-top-link" href="#/" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }) }}>Back to top</a>
      </div>
      <a className="foot-big" href={REPO}><span>github.com/</span><span>kartiks15/Baadh-watch</span></a>
      <div className="foot-meta">
        <nav aria-label="Footer"><a href={mapHref}>Live map</a><a href="#method">Method</a><a href={REPO}>Source code</a></nav>
        <p>Contains modified Copernicus Sentinel data 2026. Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the EU and ESA. © OpenStreetMap contributors. Display basemap: Sentinel-2 cloudless 2021 by EOX; terrain from AWS Terrain Tiles.</p>
        <p>Nepal, 2026</p>
      </div>
    </footer>
  )
}

// ------------------------------------------------------------------ bits

function useReveal(dep) {
  useEffect(() => {
    const els = [...document.querySelectorAll('.lp [data-reveal]:not(.in)')]
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('in')); return }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
    }), { rootMargin: '0px 0px -10% 0px' })
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [dep])
}

function Mark() {
  return (
    <svg className="mark" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 15c3-3 5 3 8 0s5 3 8 0 4-1 4-1v8H2z" fill="currentColor" />
      <circle cx="17" cy="6" r="3" fill="#ffd60a" />
    </svg>
  )
}

function Play() {
  return <svg className="play" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z" fill="currentColor" /></svg>
}

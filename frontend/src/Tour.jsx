import { useEffect, useRef, useState } from 'react'
import { flyToStop } from './map3d'
import './tour.css'

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Caption card that flies the map through `stops` (see buildTour). `onLayers` gets the layer ids each stop wants shown. */
export default function Tour({ map, stops, onLayers, onClose, padding = 40 }) {
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [arrived, setArrived] = useState(-1)
  const token = useRef(0)
  const stop = stops[i]

  useEffect(() => {
    if (!map || !stop) return
    const my = ++token.current
    setArrived(-1)
    onLayers?.(stop.layers)
    flyToStop(map, stop, { duration: reduced() ? 0 : 4200, padding }).then(() => { if (my === token.current) setArrived(i) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, map, stops])

  useEffect(() => {
    if (!playing || arrived !== i) return
    if (i >= stops.length - 1) { setPlaying(false); return }
    const t = setTimeout(() => setI((x) => Math.min(x + 1, stops.length - 1)), 5200)
    return () => clearTimeout(t)
  }, [playing, arrived, i, stops.length])

  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setI((x) => Math.min(x + 1, stops.length - 1))
      if (e.key === 'ArrowLeft') setI((x) => Math.max(x - 1, 0))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose, stops.length])

  if (!stop) return null
  return (
    <div className="tour" data-ui role="region" aria-label="Guided tour of the flood" aria-live="polite">
      <div className="tour-track" aria-hidden="true">
        {stops.map((s, k) => <span key={s.key} className={k < i ? 'done' : k === i ? 'now' : ''} />)}
      </div>
      <h3>{stop.title}</h3>
      {stop.sub && <p className="tour-sub" lang="ne">{stop.sub}</p>}
      <p className="tour-text">{stop.text}</p>
      <div className="tour-controls">
        <button type="button" onClick={() => setI(Math.max(i - 1, 0))} disabled={i === 0} aria-label="Previous stop">‹</button>
        <button type="button" className="tour-play" onClick={() => {
          if (!playing && i === stops.length - 1) setI(0)
          setPlaying(!playing)
        }}>{playing ? 'Pause' : i === stops.length - 1 ? 'Replay' : 'Play'}</button>
        <button type="button" onClick={() => setI(Math.min(i + 1, stops.length - 1))} disabled={i === stops.length - 1} aria-label="Next stop">›</button>
        <span className="tour-count">{i + 1} of {stops.length}</span>
        <button type="button" className="tour-close" onClick={onClose}>End tour</button>
      </div>
    </div>
  )
}

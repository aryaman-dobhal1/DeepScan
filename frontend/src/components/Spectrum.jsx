import { useEffect, useRef, useState } from 'react'

/** Paint a square spectrum (0–255 per bin) in silver-gelatin tones. */
export function drawSpectrum(c, data) {
  if (!c || !data) return
  const n = Math.sqrt(data.length)
  c.width = c.height = n
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(n, n)
  for (let i = 0; i < data.length; i++) {
    const v = data[i] / 255
    img.data[i * 4] = 20 + v * 231
    img.data[i * 4 + 1] = 24 + v * 228
    img.data[i * 4 + 2] = 26 + v * 220
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
}

export const SPECTRUM_CAPTION =
  'Some image generators leave repeating patterns in the frequency structure of an image. They show up here as bright dots or lines away from the centre.'
export const SPECTRUM_CAVEAT =
  'This picture is not part of the score, and a clean spectrum does not prove a photo is real. Resizing, compression and screens can add or remove these patterns.'

/** Accepts { log, lin } from the engine, or a plain array (older case-log entries). */
const pick = (data, scale) => (data?.log ? data[scale] || data.log : data)

/** The frequency fingerprint thumbnail, which opens the frequency inspector. */
export default function Spectrum({ data, reveal = true }) {
  const ref = useRef(null)
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  useEffect(() => drawSpectrum(ref.current, pick(data, 'log')), [data])
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <figure className="spectrum" data-reveal={reveal ? '' : undefined}>
      <button className="spectrum-thumb" onClick={() => setOpen(true)} aria-label="Open the frequency inspector">
        <canvas ref={ref} aria-hidden="true" />
      </button>
      <figcaption>
        <strong>Frequency fingerprint.</strong> {SPECTRUM_CAPTION}{' '}
        <button className="linkish" onClick={() => setOpen(true)}>Inspect it</button>
      </figcaption>
      <dialog ref={dialog} className="sheet" onClose={() => setOpen(false)} onClick={(e) => e.target === dialog.current && setOpen(false)}>
        {open && <FrequencyInspector data={data} onClose={() => setOpen(false)} />}
      </dialog>
    </figure>
  )
}

function FrequencyInspector({ data, onClose }) {
  const c = useRef(null)
  const [scale, setScale] = useState('log')
  const [z, setZ] = useState(1)
  const [at, setAt] = useState(null)
  const arr = pick(data, scale)
  const n = Math.sqrt(arr.length)
  useEffect(() => drawSpectrum(c.current, arr), [arr])

  const read = (e) => {
    const r = c.current.getBoundingClientRect()
    const x = Math.floor(((e.clientX - r.left) / r.width) * n)
    const y = Math.floor(((e.clientY - r.top) / r.height) * n)
    if (x < 0 || y < 0 || x >= n || y >= n) return setAt(null)
    const fx = (x - n / 2) / n, fy = (n / 2 - y) / n
    const f = Math.hypot(fx, fy)
    setAt({ x, y, fx, fy, f, v: arr[y * n + x] / 255, period: f > 0 ? 1 / f : Infinity })
  }
  const direction = (a) => {
    const ang = Math.abs((Math.atan2(a.fy, a.fx) * 180) / Math.PI) % 180
    if (ang < 22.5 || ang > 157.5) return 'side to side'
    if (ang > 67.5 && ang < 112.5) return 'up and down'
    return 'diagonally'
  }

  return (
    <div className="fi">
      <header className="fi-head">
        <h2>Frequency inspector</h2>
        <button className="btn" onClick={onClose}>Close</button>
      </header>
      <div className="fi-body">
        <div className="fi-view" data-lenis-prevent onWheel={(e) => setZ((v) => Math.min(6, Math.max(1, v * Math.exp(-e.deltaY * 0.002))))}>
          <canvas
            ref={c}
            style={{ width: `${z * 100}%` }}
            onPointerMove={read}
            onPointerLeave={() => setAt(null)}
            role="img"
            aria-label="Frequency spectrum of the analysed square. The centre is the coarsest detail, the edges the finest."
          />
        </div>
        <div className="fi-side">
          <div className="seg" role="radiogroup" aria-label="Brightness scale">
            {[['log', 'Log scale'], ['lin', 'Linear']].map(([k, l]) => (
              <button key={k} role="radio" aria-checked={scale === k} className={scale === k ? 'on' : ''} onClick={() => setScale(k)}>{l}</button>
            ))}
          </div>
          <div className="zoom">
            <button className="tool" onClick={() => setZ((v) => Math.max(1, v / 1.5))} disabled={z <= 1} aria-label="Zoom out">−</button>
            <output>{Math.round(z * 100)}%</output>
            <button className="tool" onClick={() => setZ((v) => Math.min(6, v * 1.5))} disabled={z >= 6} aria-label="Zoom in">+</button>
          </div>
          <div className="fi-read" aria-live="off">
            {at ? (
              at.f === 0 ? <p>The centre: the image’s overall brightness.</p> : (
                <>
                  <p className="fi-big">{at.period < 100 ? `${at.period.toFixed(1)} px` : 'Broad shapes'}</p>
                  <p className="small">
                    {at.period < 100 ? <>A pattern repeating about every {at.period.toFixed(1)} pixels, running {direction(at)}. </> : 'Large, slow changes across the image. '}
                    Strength {Math.round(at.v * 100)}% of the brightest bin.
                  </p>
                </>
              )
            ) : <p className="small quiet">Point at the spectrum to read a frequency.</p>}
          </div>
          <p className="small">
            The centre holds the coarse shapes of the photo; the edges hold the finest detail. Camera photos usually fade smoothly outward.
            {' '}{scale === 'log' ? 'Log scale lifts faint detail so you can see it.' : 'Linear scale shows true proportions, so only the strongest patterns remain.'}
          </p>
          <p className="small quiet">{SPECTRUM_CAVEAT}</p>
        </div>
      </div>
    </div>
  )
}
